import { describe, expect, it } from 'vitest';
import { followScreens, type Screens } from './browserHistory';

/** A stand-in for the browser: `settle()` makes the steps back asked for. */
function fake() {
  const entries: unknown[] = [null];
  let at = 0;
  let asked = 0;
  const follow = followScreens({
    pushState: (s) => void entries.splice(++at, Infinity, s),
    replaceState: (s) => void (entries[at] = s),
    back: () => void asked++,
  });
  const shown = () => (entries[at] as { cbScreens: Screens }).cbScreens.screenId;
  const press = () => follow.popped(entries[--at]);
  const settle = () => {
    while (asked) {
      asked--;
      press();
    }
  };
  return { follow, press, settle, shown, depth: () => at };
}

const screens = (screenId: string, ...history: string[]): Screens => ({ screenId, history });

describe('following the app’s screens in the browser', () => {
  it('adds an entry per screen, and Back shows the one before', () => {
    const b = fake();
    b.follow.start(screens('a'));
    b.follow.opened(screens('b', 'a'));
    b.follow.opened(screens('c', 'a', 'b'));
    expect(b.press()).toEqual(screens('b', 'a'));
    expect(b.press()).toEqual(screens('a'));
  });

  it('steps back with the app, without asking it to change again', () => {
    const b = fake();
    b.follow.start(screens('a'));
    b.follow.opened(screens('b', 'a'));
    b.follow.opened(screens('c', 'a', 'b'));
    // Two “Go back” blocks in a row.
    b.follow.wentBack(screens('b', 'a'));
    b.follow.wentBack(screens('a'));
    b.settle();
    expect([b.shown(), b.depth()]).toEqual(['a', 0]);
  });

  it('keeps a screen opened straight after going back', () => {
    const b = fake();
    b.follow.start(screens('a'));
    b.follow.opened(screens('b', 'a'));
    b.follow.wentBack(screens('a'));
    b.follow.opened(screens('c', 'a'));
    b.settle();
    expect([b.shown(), b.depth()]).toEqual(['c', 1]);
    expect(b.press()).toEqual(screens('a'));
  });

  it('ignores entries that aren’t its own', () => {
    expect(fake().follow.popped({ other: true })).toBeNull();
  });
});
