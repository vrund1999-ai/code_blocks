import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { selectedElementIds, useProjectStore } from '../model/projectStore';
import { boxedIds, type Rect } from './boxSelect';

/** How far the pointer goes before a press becomes a box rather than a click. */
const START = 6;

/**
 * Dragging from empty space (the canvas around the screen, or the screen's own
 * background) draws a box that selects elements. With Ctrl/⌘ or Shift they are
 * added to the selection. Returns the box to draw, in viewport coordinates.
 */
export function useBoxSelect(enabled: boolean) {
  const [box, setBox] = useState<Rect | null>(null);
  const stop = useRef<() => void>(() => {});
  useEffect(() => () => stop.current(), []);

  const onPointerDown = (down: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || down.button !== 0 || down.pointerType === 'touch') return;
    const target = down.target as HTMLElement;
    const scroller = down.currentTarget;
    const el = target.closest('.el-wrap');
    // Dragging an element moves it, and the toolbar isn't empty space.
    if (el ? !el.classList.contains('el-wrap-root') : target.closest('button')) return;
    // Its own scrollbar.
    if (target === scroller && (down.nativeEvent.offsetX >= scroller.clientWidth || down.nativeEvent.offsetY >= scroller.clientHeight)) return;

    const from = { x: down.clientX, y: down.clientY, left: scroller.scrollLeft, top: scroller.scrollTop };
    const before = down.ctrlKey || down.metaKey || down.shiftKey ? selectedElementIds(useProjectStore.getState().selection) : [];
    let drawing = false;

    const move = (e: PointerEvent) => {
      if (!drawing && Math.hypot(e.clientX - from.x, e.clientY - from.y) < START) return;
      drawing = true;
      // Where the press was, even if the canvas has scrolled since.
      const x = from.x + from.left - scroller.scrollLeft;
      const y = from.y + from.top - scroller.scrollTop;
      const next = { left: Math.min(x, e.clientX), top: Math.min(y, e.clientY), right: Math.max(x, e.clientX), bottom: Math.max(y, e.clientY) };
      setBox(next);
      const { project, activeScreenId, selectElements } = useProjectStore.getState();
      const screen = project.screens.find((s) => s.id === activeScreenId);
      if (!screen) return;
      const found = boxedIds(screen.root, next, (id) => scroller.querySelector(`[data-el-id="${id}"]`)?.getBoundingClientRect() ?? null);
      selectElements([...before.filter((id) => !found.includes(id)), ...found]);
    };
    const end = () => {
      stop.current();
      setBox(null);
      if (!drawing) return;
      // The click that follows a drag would undo the selection.
      const swallow = (e: MouseEvent) => e.stopPropagation();
      const allow = () => {
        window.removeEventListener('click', swallow, true);
        window.removeEventListener('pointerdown', allow, true);
      };
      window.addEventListener('click', swallow, true);
      // A drag may have no click after it. A busy browser can handle the next
      // click before the timer runs, so the next press ends this too.
      window.addEventListener('pointerdown', allow, true);
      setTimeout(allow);
    };
    stop.current();
    stop.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  return { box, onPointerDown };
}
