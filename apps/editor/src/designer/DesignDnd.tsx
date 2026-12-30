import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ELEMENT_DEFS } from '../model/elements';
import { selectedElementIds, useProjectStore } from '../model/projectStore';
import { canPlaceInside, findElement, findInProject, findParent, layerDropTarget, topElements, type LayerDrop } from '../model/tree';
import type { ElementType, UIElement } from '../model/types';
import { gridIndex } from './gridIndex';

export type DragData = { source: 'palette'; elementType: ElementType } | { source: 'element'; id: string };

interface DropTarget {
  parentId: string;
  index: number;
  /** Set when the pointer is over the Layers panel. */
  mark?: LayerDrop['mark'];
}

/** What a Layers row is called when dragged, apart from its element on the canvas. */
export const LAYER = 'layer:';

interface DesignDndValue {
  dropTarget: DropTarget | null;
  /** The elements being dragged: several when one of a selection is. */
  draggingIds: string[];
}

const Ctx = createContext<DesignDndValue>({ dropTarget: null, draggingIds: [] });
export const useDesignDnd = () => useContext(Ctx);

/**
 * The Layers row under the pointer. It's looked up here because dnd-kit reports
 * what the pointer is over one move late, too late for rows this thin.
 */
function layerRowAt(x: number, y: number): HTMLElement | null {
  const hit = (el: Element) => {
    const r = el.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y < r.bottom;
  };
  const tree = document.querySelector('.layers');
  // Rows scrolled out of the panel aren't there to drop on.
  return tree && hit(tree) ? (Array.from(tree.querySelectorAll<HTMLElement>('[data-layer-id]')).find(hit) ?? null) : null;
}

function layerTarget(root: UIElement, row: HTMLElement, x: number, y: number): DropTarget | null {
  const r = row.getBoundingClientRect();
  const depth = Math.floor((x - r.left - 4) / 14);
  return layerDropTarget(root, row.dataset.layerId!, (y - r.top) / r.height, depth, row.getAttribute('aria-expanded') === 'true');
}

/** Prefer the innermost element under the pointer. */
const deepestUnderPointer: CollisionDetection = (args) => {
  const area = (id: string | number) => {
    const r = args.droppableRects.get(id);
    return r ? r.width * r.height : Infinity;
  };
  return pointerWithin(args).sort((a, b) => area(a.id) - area(b.id));
};

/**
 * Boxes lay out their children by `direction`; List cards by `cardDirection`.
 * A grid fills its rows left to right, so it counts as a row here.
 */
function isRow(el: UIElement | null): boolean {
  const pv = el?.type === 'list' ? el.props.cardDirection : el?.props.direction;
  return pv?.kind === 'static' && (pv.value === 'row' || pv.value === 'grid');
}

function isGrid(el: UIElement | null): boolean {
  const pv = el?.type === 'list' ? undefined : el?.props.direction;
  return pv?.kind === 'static' && pv.value === 'grid';
}

const rectOf = (id: string) => document.querySelector(`[data-el-id="${id}"]`)?.getBoundingClientRect() ?? null;

function computeTarget(
  under: string | HTMLElement,
  x: number,
  y: number,
  draggingIds: string[],
  draggingType: ElementType | null,
): DropTarget | null {
  const { project, activeScreenId } = useProjectStore.getState();
  const screen = project.screens.find((s) => s.id === activeScreenId);
  if (!screen) return null;
  /** Never drop an element inside itself, and keep List cards to what they can repeat. */
  const allowed = (target: DropTarget | null) => {
    if (!target) return null;
    for (const id of draggingIds) {
      const dragged = findElement(screen.root, id);
      if (dragged && findElement(dragged, target.parentId)) return null;
      if (dragged && !canPlaceInside(screen.root, target.parentId, dragged)) return null;
    }
    return draggingType && !canPlaceInside(screen.root, target.parentId, draggingType) ? null : target;
  };
  if (typeof under !== 'string') return allowed(layerTarget(screen.root, under, x, y));
  const overId = under;

  const over = findElement(screen.root, overId);
  const rect = rectOf(overId);
  if (!over || !rect) return null;

  const parent = findParent(screen.root, overId);
  const parentRow = isRow(parent);
  const beforeAfter = (): DropTarget | null => {
    if (!parent) return null;
    const i = parent.children.findIndex((c) => c.id === overId);
    // In a grid, left or right of the middle; a row's items are side by side too.
    const after = parentRow ? x > rect.left + rect.width / 2 : y > rect.top + rect.height / 2;
    return { parentId: parent.id, index: after ? i + 1 : i };
  };

  let target: DropTarget | null;
  if (ELEMENT_DEFS[over.type].canHaveChildren) {
    // Near the edge of a box → place next to it; otherwise → inside it.
    const size = parentRow ? rect.width : rect.height;
    const band = Math.min(14, size * 0.2);
    const pos = parentRow ? x - rect.left : y - rect.top;
    if (parent && (pos < band || pos > size - band)) {
      target = beforeAfter();
    } else {
      const row = isRow(over);
      let index = over.children.length;
      if (isGrid(over)) {
        index = gridIndex(over.children.map((c) => rectOf(c.id)), x, y);
      } else {
        for (let i = 0; i < over.children.length; i++) {
          const r = rectOf(over.children[i].id);
          if (r && (row ? x < r.left + r.width / 2 : y < r.top + r.height / 2)) {
            index = i;
            break;
          }
        }
      }
      target = { parentId: over.id, index };
    }
  } else {
    target = beforeAfter();
  }

  return allowed(target);
}

export function DesignDnd({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<DragData | null>(null);
  const [dropTarget, setDropTargetState] = useState<DropTarget | null>(null);
  // On the screen the drop lands where the indicator was last shown: recomputing
  // on drop is unreliable because the indicator itself shifts the layout.
  // Layers rows don't shift, so those are looked up again (see onDragEnd).
  const lastTarget = useRef<DropTarget | null>(null);
  const setDropTarget = (t: DropTarget | null) => {
    lastTarget.current = t;
    setDropTargetState(t);
  };
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  // Where the pointer really is. dnd-kit's own distance includes how far the
  // sidebar has scrolled, which would put it on the wrong Layers row.
  const at = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const move = (e: PointerEvent) => void (at.current = { x: e.clientX, y: e.clientY });
    window.addEventListener('pointermove', move, true);
    return () => window.removeEventListener('pointermove', move, true);
  }, []);

  // Dragging one of several selected elements takes them all.
  const dragged = (id: string): string[] => {
    const { project, selection } = useProjectStore.getState();
    const selected = selectedElementIds(selection);
    const screen = findInProject(project, id)?.screen;
    return screen && selected.length > 1 && selected.includes(id) ? topElements(screen.root, selected).map((e) => e.id) : [id];
  };
  const draggingIds = active?.source === 'element' ? dragged(active.id) : [];

  const pointer = (e: DragMoveEvent) => {
    const ev = e.activatorEvent as PointerEvent;
    return { x: ev.clientX + e.delta.x, y: ev.clientY + e.delta.y };
  };

  const onDragStart = (e: DragStartEvent) => setActive(e.active.data.current as DragData);
  const onDragMove = (e: DragMoveEvent) => {
    const row = layerRowAt(at.current.x, at.current.y);
    if (!row && !e.over) return setDropTarget(null);
    const { x, y } = row ? at.current : pointer(e);
    setDropTarget(computeTarget(row ?? String(e.over!.id), x, y, draggingIds, active?.source === 'palette' ? active.elementType : null));
  };
  const onDragEnd = (e: DragEndEvent) => {
    const data = e.active.data.current as DragData | undefined;
    let target = e.over || lastTarget.current?.mark ? lastTarget.current : null;
    // dnd-kit reports moves a step late, so a quick release can get here before
    // the last one: on Layers, take the row the pointer is on now.
    const row = layerRowAt(at.current.x, at.current.y);
    if (data && row) {
      const ids = data.source === 'element' ? dragged(data.id) : [];
      target = computeTarget(row, at.current.x, at.current.y, ids, data.source === 'palette' ? data.elementType : null);
    }
    setActive(null);
    setDropTarget(null);
    if (!data || !target) return;
    const store = useProjectStore.getState();
    if (data.source === 'palette') store.addElement(data.elementType, target.parentId, target.index);
    else {
      const ids = dragged(data.id);
      if (ids.length > 1) store.moveElements(ids, target.parentId, target.index);
      else store.moveElement(data.id, target.parentId, target.index);
      // Selecting it opens the boxes around it, so it shows where it went.
      if (ids.length === 1 && target.mark) store.select({ kind: 'element', id: data.id });
    }
  };

  let overlay: ReactNode = null;
  if (active?.source === 'palette') {
    const def = ELEMENT_DEFS[active.elementType];
    overlay = (
      <div className="drag-chip">
        <span className="icon">{def.icon}</span> {def.label}
      </div>
    );
  } else if (active?.source === 'element') {
    const found = findInProject(useProjectStore.getState().project, active.id);
    if (found) {
      overlay = (
        <div className="drag-chip">
          {draggingIds.length > 1 ? `${draggingIds.length} elements` : `${ELEMENT_DEFS[found.el.type].icon} ${found.el.name}`}
        </div>
      );
    }
  }

  return (
    // dnd-kit can report a last move after the drop (a very quick release), which
    // must not leave the drop line behind.
    <Ctx.Provider value={{ dropTarget: active ? dropTarget : null, draggingIds }}>
      <DndContext
        sensors={sensors}
        // Layers is near the bottom of the sidebar, where the usual scrolling
        // zone would move its rows away while something is aimed at them.
        autoScroll={dropTarget?.mark ? { threshold: { x: 0, y: 0.05 } } : undefined}
        collisionDetection={deepestUnderPointer}
        onDragStart={onDragStart}
        onDragMove={onDragMove}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setActive(null);
          setDropTarget(null);
        }}
      >
        {children}
        <DragOverlay dropAnimation={null}>{overlay}</DragOverlay>
      </DndContext>
    </Ctx.Provider>
  );
}
