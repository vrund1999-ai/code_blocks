// Holding a finger still on something opens its menu, as a right-click does.
// Some touch browsers (Safari on iPad) never send that on their own.

export const LONG_PRESS_MS = 500;
/** How far a finger may wander and still be holding still. */
const SLOP = 10;

interface Press {
  pointerType: string;
  isPrimary: boolean;
  clientX: number;
  clientY: number;
  target: EventTarget | null;
}

/**
 * Watches `root` for long presses. `open` shows the menu of what's pressed and
 * says whether there was one. Returns a function that stops watching.
 */
export function watchLongPress(root: EventTarget, open: (target: EventTarget, x: number, y: number) => boolean): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let start: { x: number; y: number } | null = null;

  const cancel = () => {
    clearTimeout(timer);
    start = null;
  };
  /** Lifting the finger clicks what it was on, which a menu just opened mustn't count. */
  const swallow = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
    root.removeEventListener('click', swallow, true);
  };
  const down = (e: Event) => {
    const p = e as unknown as Press;
    root.removeEventListener('click', swallow, true);
    cancel();
    // A second finger is a pinch, not a press.
    if (p.pointerType !== 'touch' || !p.isPrimary || !p.target) return;
    const { target, clientX, clientY } = p;
    start = { x: clientX, y: clientY };
    timer = setTimeout(() => {
      start = null;
      if (open(target, clientX, clientY)) root.addEventListener('click', swallow, true);
    }, LONG_PRESS_MS);
  };
  const move = (e: Event) => {
    const p = e as unknown as Press;
    if (start && Math.hypot(p.clientX - start.x, p.clientY - start.y) > SLOP) cancel();
  };

  const listeners: [string, (e: Event) => void][] = [
    ['pointerdown', down],
    ['pointermove', move],
    ['pointerup', cancel],
    ['pointercancel', cancel],
    // The browser opened the menu itself (Android does).
    ['contextmenu', cancel],
  ];
  for (const [type, listener] of listeners) root.addEventListener(type, listener, true);
  return () => {
    cancel();
    root.removeEventListener('click', swallow, true);
    for (const [type, listener] of listeners) root.removeEventListener(type, listener, true);
  };
}

/** Long presses anywhere in the page, sent on as right-clicks. */
export const longPressAsRightClick = () =>
  watchLongPress(document, (target, clientX, clientY) => {
    // False when something handled it, which is when a menu of ours opened.
    return !target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY, button: 2 }));
  });
