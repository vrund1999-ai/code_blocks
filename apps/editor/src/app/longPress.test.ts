import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LONG_PRESS_MS, watchLongPress } from './longPress';

const touch = (type: string, over: Record<string, unknown> = {}) =>
  Object.assign(new Event(type, { cancelable: true }), { pointerType: 'touch', isPrimary: true, clientX: 5, clientY: 5, ...over });

describe('long press', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setUp = () => {
    const root = new EventTarget();
    const open = vi.fn(() => true);
    watchLongPress(root, open);
    const hold = (ms = LONG_PRESS_MS) => vi.advanceTimersByTime(ms);
    return { root, open, hold };
  };

  it('opens after holding still, and swallows the click that lifting makes', () => {
    const { root, open, hold } = setUp();
    root.dispatchEvent(touch('pointerdown'));
    root.dispatchEvent(touch('pointermove', { clientX: 9 }));
    hold();
    expect(open).toHaveBeenCalledWith(root, 5, 5);
    const click = new Event('click', { cancelable: true });
    root.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
  });

  it.each([
    ['lifting early', 'pointerup', {}],
    ['moving away', 'pointermove', { clientX: 40 }],
    ['a second finger', 'pointerdown', { isPrimary: false }],
    ['the browser’s own menu', 'contextmenu', {}],
    ['scrolling', 'pointercancel', {}],
  ])('is called off by %s', (_, type, over) => {
    const { root, open, hold } = setUp();
    root.dispatchEvent(touch('pointerdown'));
    root.dispatchEvent(touch(type, over));
    hold();
    expect(open).not.toHaveBeenCalled();
  });

  it('leaves a mouse alone', () => {
    const { root, open, hold } = setUp();
    root.dispatchEvent(touch('pointerdown', { pointerType: 'mouse' }));
    hold();
    expect(open).not.toHaveBeenCalled();
  });
});
