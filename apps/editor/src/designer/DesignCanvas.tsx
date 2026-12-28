import { useDraggable, useDroppable } from '@dnd-kit/core';
import { useMemo, useState, type ReactNode } from 'react';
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
  children,
}: {
  el: UIElement;
  isRoot: boolean;
  fixedWidth: boolean;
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

const DEVICES = {
  phone: { label: '📱 Phone', width: 390 },
  tablet: { label: 'Tablet', width: 768 },
  desktop: { label: '🖥 Desktop', width: 1100 },
};

export function DeviceFrame({
  children,
  device,
  title,
}: {
  children: ReactNode;
  device: keyof typeof DEVICES;
  title: string;
}) {
  return (
    <div className="device" style={{ width: DEVICES[device].width }}>
      <div className="device-bar">
        <span className="dot" />
        <span className="dot" />
        <span className="dot" />
        <span className="device-title">{title}</span>
      </div>
      <div className="device-body">{children}</div>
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
  const [device, setDevice] = useState<keyof typeof DEVICES>('phone');

  const hooks = useMemo<DesignHooks>(
    () => ({
      wrap: (el, isRoot, content, fixedWidth) => (
        <DesignNode key={el.id} el={el} isRoot={isRoot} fixedWidth={fixedWidth}>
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
          <button
            key={k}
            className={`chip ${device === k ? 'active' : ''}`}
            onClick={() => setDevice(k as keyof typeof DEVICES)}
          >
            {d.label}
          </button>
        ))}
        {!running && <AppChecks />}
        {running && <span className="running-note">▶ Running — use your app below. Press Stop to keep editing.</span>}
      </div>
      <div className={`canvas-scroll ${running ? '' : 'selectable'}`} onPointerDown={onPointerDown}>
        <DeviceFrame device={device} title={running ? 'Running' : screenName}>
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
