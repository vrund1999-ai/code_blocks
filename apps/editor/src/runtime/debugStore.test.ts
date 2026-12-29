import { beforeEach, describe, expect, it } from 'vitest';
import { holdBefore, releaseAll, resume, step, toggleBreakpoint, useDebugStore } from './debugStore';

const shown = () => useDebugStore.getState().held.map((h) => h.nodeId);

/** A run going through `blocks` in order, noting each one it gets to do. */
function run(blocks: string[], done: string[]) {
  const id = {};
  return (async () => {
    for (const block of blocks) {
      await holdBefore(block, id);
      done.push(block);
    }
  })();
}

const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  releaseAll();
  useDebugStore.setState({ breakpoints: {} });
});

describe('the step-through debugger', () => {
  it('lets a run through when there’s no pause point', () => {
    expect(holdBefore('a', {})).toBeUndefined();
  });

  it('pauses before a block, steps one at a time, and carries on to the next pause point', async () => {
    toggleBreakpoint('b');
    toggleBreakpoint('e');
    const done: string[] = [];
    const finished = run(['a', 'b', 'c', 'd', 'e', 'f'], done);
    await settle();
    expect([done, shown()]).toEqual([['a'], ['b']]);
    step();
    await settle();
    expect([done, shown()]).toEqual([['a', 'b'], ['c']]);
    resume();
    await settle();
    expect([done, shown()]).toEqual([['a', 'b', 'c', 'd'], ['e']]);
    resume();
    await finished;
    expect(done).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(shown()).toEqual([]);
  });

  it('holds other runs while one is paused, and Step stays with its own run', async () => {
    toggleBreakpoint('a');
    const first: string[] = [];
    const second: string[] = [];
    const one = run(['a', 'b'], first);
    const two = run(['x', 'y'], second);
    await settle();
    expect(shown()).toEqual(['a', 'x']);
    expect(second).toEqual([]);
    step();
    await settle();
    expect(shown()).toEqual(['b', 'x']);
    resume();
    await Promise.all([one, two]);
    expect([first, second]).toEqual([['a', 'b'], ['x', 'y']]);
  });

  it('lets everything go on Stop, keeping the pause points', async () => {
    toggleBreakpoint('a');
    const done: string[] = [];
    const finished = run(['a'], done);
    await settle();
    releaseAll();
    await finished;
    expect(useDebugStore.getState().breakpoints).toEqual({ a: true });
    toggleBreakpoint('a');
    expect(useDebugStore.getState().breakpoints).toEqual({});
  });
});
