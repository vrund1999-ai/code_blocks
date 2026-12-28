import { useDraggable } from '@dnd-kit/core';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type MouseEvent } from 'react';
import { create } from 'zustand';
import { isMenuKey, wantsBrowserMenu } from '../app/contextMenuStore';
import { ELEMENT_DEFS } from '../model/elements';
import { selectedElementIds, useProjectStore } from '../model/projectStore';
import { ancestorIds, hasItemLink, layerMoveTarget, layerRows } from '../model/tree';
import { LAYER, useDesignDnd, type DragData } from './DesignDnd';
import { openElementMenu } from './elementMenu';

/** The element whose layer row the pointer is over, outlined on the canvas. */
export const useLayerHover = create<{ id: string | null }>(() => ({ id: null }));

const showOnCanvas = (id: string) =>
  document.querySelector(`.design-canvas [data-el-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });

/** A row that can be dragged to move its element. DesignDnd finds the row it's dropped on. */
function DragRow({ id, fixed, ...props }: HTMLAttributes<HTMLDivElement> & { id: string; fixed: boolean }) {
  const data: DragData = { source: 'element', id };
  const { setNodeRef, listeners } = useDraggable({ id: LAYER + id, data, disabled: fixed });
  return <div {...props} {...(fixed ? undefined : listeners)} ref={setNodeRef} />;
}

/**
 * A tree outline of the open screen. Click a row to select its element, even
 * one deep inside boxes or a List's card; double-click to rename it. Arrow
 * keys move through the rows and open or close them; with Alt, they move the
 * selected element. Ctrl/⌘+click selects several, and Shift+click or
 * Shift+arrows select a run of rows. Dragging a row moves its element.
 */
export function LayersPanel() {
  const screen = useProjectStore((s) => s.project.screens.find((x) => x.id === s.activeScreenId) ?? s.project.screens[0]);
  const selectedId = useProjectStore((s) => (s.selection?.kind === 'element' ? s.selection.id : null));
  const selection = useProjectStore((s) => s.selection);
  const selectedIds = selectedElementIds(selection);
  const { select, renameElement, moveElement, toggleElement, selectElements } = useProjectStore.getState();
  // Where a run of rows picked with Shift starts.
  const anchor = useRef<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);
  const mark = useDesignDnd().dropTarget?.mark;
  const treeRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => useLayerHover.setState({ id: null }), []);

  const rows = useMemo(() => layerRows(screen.root, collapsed), [screen.root, collapsed]);

  // Open the boxes around an element selected on the canvas, and bring its row into view.
  useEffect(() => {
    if (!selectedId) return;
    const around = ancestorIds(screen.root, selectedId);
    if (around.some((id) => collapsed.has(id))) {
      setCollapsed((c) => new Set([...c].filter((id) => !around.includes(id))));
      return;
    }
    treeRef.current?.querySelector(`[data-layer-id="${selectedId}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedId, screen.root, collapsed]);

  const toggle = (id: string, open?: boolean) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (open ?? next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const pick = (id: string) => {
    anchor.current = id;
    select({ kind: 'element', id });
    showOnCanvas(id);
  };
  const pickRun = (id: string) => {
    const at = (x: string | null) => rows.findIndex((r) => r.el.id === x);
    const from = at(anchor.current) >= 0 ? at(anchor.current) : at(selectedId);
    if (from < 0) return pick(id);
    const [a, b] = [from, at(id)].sort((x, y) => x - y);
    anchor.current = rows[from].el.id;
    selectElements(rows.slice(a, b + 1).map((r) => r.el.id), id);
    showOnCanvas(id);
  };
  const onRowClick = (id: string, e: MouseEvent<HTMLElement>) => {
    e.currentTarget.focus();
    if (e.shiftKey) pickRun(id);
    else if (e.ctrlKey || e.metaKey) {
      anchor.current = id;
      toggleElement(id);
    } else pick(id);
  };

  const openMenu = (id: string, at: { x: number; y: number }, isRoot: boolean) =>
    openElementMenu(id, at, isRoot ? undefined : () => setEditing(id));

  const onKeyDown = (e: KeyboardEvent) => {
    if (editing) return;
    const i = rows.findIndex((r) => r.el.id === selectedId);
    const row = rows[i];
    const focusRow = (id: string, run = false) => {
      if (run) pickRun(id);
      else pick(id);
      requestAnimationFrame(() => treeRef.current?.querySelector<HTMLElement>(`[data-layer-id="${id}"]`)?.focus());
    };
    const arrow = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key);
    if (row && isMenuKey(e)) {
      e.preventDefault();
      const box = (e.target as HTMLElement).getBoundingClientRect();
      openMenu(row.el.id, { x: box.left + 24, y: box.bottom }, row.depth === 0);
    } else if (arrow && e.altKey) {
      // Alt+arrows move the element: up or down, into the box above it, or out of its box.
      e.preventDefault();
      if (selectedIds.length > 1) return;
      const to = row && layerMoveTarget(screen.root, row.el.id, e.key as 'ArrowUp');
      if (!to) return;
      moveElement(row.el.id, to.parentId, to.index);
      setCollapsed((c) => new Set([...c].filter((id) => id !== to.parentId)));
      focusRow(row.el.id);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) focusRow(next.el.id, e.shiftKey);
    } else if (row && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault();
      const hasKids = row.el.children.length > 0;
      const open = hasKids && !collapsed.has(row.el.id);
      if (e.key === 'ArrowRight' && hasKids) {
        if (open) focusRow(row.el.children[0].id);
        else toggle(row.el.id, true);
      } else if (e.key === 'ArrowLeft') {
        if (open) toggle(row.el.id, false);
        else if (row.parentId) focusRow(row.parentId);
      }
    } else if (row && e.key === 'F2' && row.depth > 0) {
      e.preventDefault();
      setEditing(row.el.id);
    }
  };

  return (
    <div className="panel-section layers-panel">
      <h2 className="panel-title">Layers</h2>
      <div
        ref={treeRef}
        className="layers"
        role="tree"
        aria-label="Layers"
        aria-multiselectable
        onKeyDown={onKeyDown}
        onPointerLeave={() => useLayerHover.setState({ id: null })}
      >
        {rows.map(({ el, depth, inCard }) => {
          const def = ELEMENT_DEFS[el.type];
          const isRoot = depth === 0;
          const hasKids = el.children.length > 0;
          const open = hasKids && !collapsed.has(el.id);
          const selected = selectedIds.includes(el.id);
          return (
            <DragRow
              key={el.id}
              id={el.id}
              fixed={isRoot || editing === el.id}
              data-layer-id={el.id}
              className={['layer-row', selected && 'selected', inCard && 'in-card', mark?.id === el.id && `drop-${mark.where}`]
                .filter(Boolean)
                .join(' ')}
              role="treeitem"
              aria-level={depth + 1}
              aria-selected={selected}
              aria-expanded={hasKids ? open : undefined}
              // Other rows are named by the text they show, so speech input can use it.
              aria-label={isRoot ? `${screen.name} (screen)` : undefined}
              tabIndex={el.id === selectedId || (!selectedId && isRoot) ? 0 : -1}
              style={{ paddingLeft: 4 + depth * 14, '--drop-indent': `${4 + (mark?.depth ?? 0) * 14}px` } as CSSProperties}
              onClick={(e) => onRowClick(el.id, e)}
              onMouseDown={(e) => e.shiftKey && e.preventDefault()}
              onDoubleClick={() => !isRoot && setEditing(el.id)}
              onContextMenu={(e) => {
                if (wantsBrowserMenu(e.target)) return;
                e.preventDefault();
                openMenu(el.id, { x: e.clientX, y: e.clientY }, isRoot);
              }}
              onPointerEnter={() => useLayerHover.setState({ id: el.id })}
              title={isRoot ? 'The screen itself' : `${def.label}${inCard ? ', in each card' : ''}. Drag to move it; double-click to rename; Alt+arrow keys move it too.`}
            >
              <span
                className="layer-toggle"
                aria-hidden
                onClick={(e) => {
                  if (!hasKids) return;
                  e.stopPropagation();
                  toggle(el.id);
                }}
              >
                {hasKids ? (open ? '▾' : '▸') : ''}
              </span>
              <span className="layer-icon" aria-hidden>
                {isRoot ? '📄' : def.icon}
              </span>
              {editing === el.id ? (
                <input
                  autoFocus
                  className="field-input layer-name-input"
                  aria-label="Element name"
                  defaultValue={el.name}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') {
                      e.currentTarget.value = el.name;
                      setEditing(null);
                    }
                  }}
                  onBlur={(e) => {
                    const name = e.target.value.trim();
                    if (editing === el.id && name && name !== el.name) renameElement(el.id, name);
                    setEditing(null);
                  }}
                />
              ) : (
                <span className="layer-name">{isRoot ? screen.name : el.name}</span>
              )}
              {el.type === 'list' && !isRoot && <span className="layer-hint">card for each item</span>}
              {!inCard && hasItemLink(el) && (
                <span className="layer-hint warn" title="Linked to a list item, but not inside a List. Select it to fix this.">
                  ⚠ not in a List
                </span>
              )}
            </DragRow>
          );
        })}
      </div>
    </div>
  );
}
