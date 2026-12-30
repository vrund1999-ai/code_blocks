import { useDraggable, useDroppable } from '@dnd-kit/core';
import { useMemo, useState, type ReactNode, useRef, type CSSProperties } from 'react';
import { wantsBrowserMenu } from '../app/contextMenuStore';
import { ELEMENT_DEFS } from '../model/elements';
import { selectedElementIds, useProjectStore } from '../model/projectStore';
import type { UIElement } from '../model/types';
import { AppView, type DesignHooks } from '../runtime/Renderer';
import { useRuntimeStore } from '../runtime/runtimeStore';
import { useDesignDnd, type DragData } from './DesignDnd';
import { AppChecks } from './AppChecks';
import { useBoxSelect } from './useBoxSelect';
import { openElementMenu } from './elementMenu';
import { useLayerHover } from './LayersPanel';

function DesignNode({
  el,
  isRoot,
  fixedWidth,
  size,
  children,
}: {
  el: UIElement;
  isRoot: boolean;
  fixedWidth: boolean;
  /** A share or “fill” size, which the wrapper takes in the element's place. */
  size: CSSProperties;
  children: ReactNode;
}) {
  const { draggingIds } = useDesignDnd();
  const selected = useProjectStore((s) => selectedElementIds(s.selection).includes(el.id));
  const select = useProjectStore((s) => s.select);
  const hovered = useLayerHover((s) => s.id === el.id);
  const drag = useDraggable({
    id: `el:${el.id}`,
    data: { source: 'element', id: el.id } satisfies DragData,
    disabled: isRoot,
  });
  const drop = useDroppable({ id: el.id });

  return (
    <div
      ref={(node) => {
        drag.setNodeRef(node);
        drop.setNodeRef(node);
      }}
      data-el-id={el.id}
      style={size}
      className={[
        'el-wrap',
        `el-wrap-${el.type}`,
        isRoot && 'el-wrap-root',
        fixedWidth && 'fixed-width',
        selected && 'selected',
        hovered && 'layer-hover',
        draggingIds.includes(el.id) && 'dragging',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={(e) => {
        e.stopPropagation();
        // Ctrl/⌘ or Shift adds the element to the selection, or takes it out.
        if (e.ctrlKey || e.metaKey || e.shiftKey) useProjectStore.getState().toggleElement(el.id);
        else select({ kind: 'element', id: el.id });
      }}
      // Shift+click would otherwise highlight text, which Ctrl+C then copies instead.
      onMouseDown={(e) => e.shiftKey && e.preventDefault()}
      onContextMenu={(e) => {
        e.stopPropagation();
        if (wantsBrowserMenu(e.target)) return;
        e.preventDefault();
        openElementMenu(el.id, { x: e.clientX, y: e.clientY });
      }}
      {...(isRoot ? {} : drag.listeners)}
      {...(isRoot ? {} : drag.attributes)}
      // A group rather than dnd-kit's button: it holds the element's preview,
      // which can have inputs and buttons of its own. The keyboard picks
      // elements in the Layers panel.
      role="group"
      aria-label={isRoot ? undefined : el.name}
      tabIndex={-1}
    >
      {!isRoot && (
        <span className="el-tag">
          {ELEMENT_DEFS[el.type].icon} {el.name}
        </span>
      )}
      {children}
    </div>
  );
}

export const DEVICES = {
  phone: { label: '📱 Phone', width: 390 },
  tablet: { label: 'Tablet', width: 768 },
  desktop: { label: '🖥 Desktop', width: 1100 },
};

const MIN_WIDTH = 280;
const MAX_WIDTH = 1600;
/** How far an arrow key moves the preview's edge; with Shift, five times as far. */
const STEP = 10;

/** The preview's right edge: drag it, or use the arrow keys, to set any width. */
function ResizeHandle({ width, onResize }: { width: number; onResize(width: number): void }) {
  const drag = useRef<{ x: number; width: number; most: number } | null>(null);

  /** The frame as it is on screen, which a small window makes narrower than asked for, and the room it has. */
  const measure = (handle: HTMLElement) => {
    const wrap = handle.parentElement!;
    const scroll = wrap.parentElement!;
    const style = getComputedStyle(scroll);
    const room = scroll.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return { width: wrap.offsetWidth, most: Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.floor(room))) };
  };
  const clamp = (w: number, most: number) => Math.round(Math.max(MIN_WIDTH, Math.min(most, w)));

  return (
    <div
      className="device-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="Preview width"
      aria-valuenow={width}
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={MAX_WIDTH}
      tabIndex={0}
      title="Drag to resize the preview"
      // Neither a drag nor a click here selects anything on the canvas.
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, ...measure(e.currentTarget) };
      }}
      // The frame is centred, so its width changes by twice what the edge moves.
      onPointerMove={(e) => {
        const from = drag.current;
        if (from) onResize(clamp(from.width + 2 * (e.clientX - from.x), from.most));
      }}
      onLostPointerCapture={() => (drag.current = null)}
      onKeyDown={(e) => {
        const by = (e.key === 'ArrowRight' ? STEP : e.key === 'ArrowLeft' ? -STEP : 0) * (e.shiftKey ? 5 : 1);
        if (!by) return;
        e.preventDefault();
        e.stopPropagation();
        const now = measure(e.currentTarget);
        onResize(clamp(now.width + by, now.most));
      }}
    />
  );
}

export function DeviceFrame({
  children,
  width,
  title,
  onResize,
}: {
  children: ReactNode;
  width: number;
  title: string;
  /** Given, the frame has an edge to drag. */
  onResize?(width: number): void;
}) {
  const frame = (
    <div className="device" style={{ width }}>
      <div className="device-bar">
        <span className="dot" />
        <span className="dot" />
        <span className="dot" />
        <span className="device-title">{title}</span>
      </div>
      <div className="device-body">{children}</div>
    </div>
  );
  if (!onResize) return frame;
  return (
    <div className="device-wrap" style={{ width }}>
      {frame}
      <ResizeHandle width={width} onResize={onResize} />
    </div>
  );
}

export function DesignCanvas() {
  const screenId = useProjectStore((s) => s.activeScreenId);
  const screenName = useProjectStore((s) => s.project.screens.find((x) => x.id === s.activeScreenId)?.name ?? '');
  const select = useProjectStore((s) => s.select);
  const running = useRuntimeStore((s) => s.running);
  const runScreenId = useRuntimeStore((s) => s.screenId);
  const { dropTarget } = useDesignDnd();
  const { box, onPointerDown } = useBoxSelect(!running);
  const [width, setWidth] = useState(DEVICES.phone.width);

  const hooks = useMemo<DesignHooks>(
    () => ({
      wrap: (el, isRoot, content, fixedWidth, size) => (
        <DesignNode key={el.id} el={el} isRoot={isRoot} fixedWidth={fixedWidth} size={size}>
          {content}
        </DesignNode>
      ),
      dropIndex: (id) => (dropTarget?.parentId === id ? dropTarget.index : null),
    }),
    [dropTarget],
  );

  return (
    <div className="design-canvas" onClick={(e) => !(e.ctrlKey || e.metaKey || e.shiftKey) && select(null)}>
      <div className="canvas-toolbar" onClick={(e) => e.stopPropagation()}>
        {Object.entries(DEVICES).map(([k, d]) => (
          <button key={k} className={`chip ${width === d.width ? 'active' : ''}`} onClick={() => setWidth(d.width)}>
            {d.label}
          </button>
        ))}
        {!Object.values(DEVICES).some((d) => d.width === width) && <span className="width-note">{width} px</span>}
        {!running && <AppChecks />}
        {running && <span className="running-note">▶ Running — use your app below. Press Stop to keep editing.</span>}
      </div>
      <div className={`canvas-scroll ${running ? '' : 'selectable'}`} onPointerDown={onPointerDown}>
        <DeviceFrame width={width} title={running ? 'Running' : screenName} onResize={setWidth}>
          {running && runScreenId ? (
            <AppView screenId={runScreenId} mode="run" />
          ) : (
            <AppView screenId={screenId} mode="design" design={hooks} />
          )}
        </DeviceFrame>
      </div>
      {box && (
        <div className="select-box" style={{ left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top }} />
      )}
    </div>
  );
}
