// The step-through debugger (RT-3): the blocks to pause at, and the runs held
// at one. Pause points belong to the editor, not the project file.
//
// Several runs can be going at once (two clicks, a timer). While one is paused,
// any other waits behind it, so nothing changes under the person's eyes.

import type { Locals } from '@code-blocks/engine/interpreter';
import { create } from 'zustand';

interface Held {
  nodeId: string;
  /** The same object for every block of one run, so *Step* can follow it. */
  run: object;
  /** Its local variables, as they are while it waits. */
  locals: { name: string; value: unknown }[];
  release(): void;
}

interface DebugState {
  breakpoints: Record<string, true>;
  /** Runs waiting before a block. The first is the one shown. */
  held: Held[];
}

export const useDebugStore = create<DebugState>()(() => ({ breakpoints: {}, held: [] }));

/** The run *Step* was pressed on, which pauses again at its next block. */
let stepping: object | null = null;

export function toggleBreakpoint(nodeId: string) {
  useDebugStore.setState((s) => {
    const breakpoints = { ...s.breakpoints };
    if (breakpoints[nodeId]) delete breakpoints[nodeId];
    else breakpoints[nodeId] = true;
    return { breakpoints };
  });
}

export const isPaused = () => useDebugStore.getState().held.length > 0;

/** Called before each step of a run. Returns a promise when the run has to wait. */
export function holdBefore(nodeId: string, run: object, locals: Locals = new Map()): Promise<void> | void {
  const { breakpoints, held } = useDebugStore.getState();
  const stepped = run === stepping;
  if (!stepped && !breakpoints[nodeId] && !held.length) return;
  return new Promise((release) => {
    const entry: Held = { nodeId, run, locals: [...locals.values()], release };
    // The run being stepped through stays the one on show.
    useDebugStore.setState((s) => ({ held: stepped ? [entry, ...s.held] : [...s.held, entry] }));
    if (stepped) stepping = null;
  });
}

/** Runs the block shown, then pauses before the next one of the same run. */
export function step() {
  const [first, ...rest] = useDebugStore.getState().held;
  if (!first) return;
  stepping = first.run;
  useDebugStore.setState({ held: rest });
  first.release();
}

/** Carries on until the next pause point. Runs waiting at one stay there. */
export function resume() {
  stepping = null;
  const { held, breakpoints } = useDebugStore.getState();
  const [first, ...rest] = held;
  if (!first) return;
  const stay = rest.filter((h) => breakpoints[h.nodeId]);
  useDebugStore.setState({ held: stay });
  first.release();
  for (const h of rest) if (!breakpoints[h.nodeId]) h.release();
}

/** For Stop and a fresh run: lets every held run go. The pause points stay. */
export function releaseAll() {
  stepping = null;
  const { held } = useDebugStore.getState();
  if (!held.length) return;
  useDebugStore.setState({ held: [] });
  for (const h of held) h.release();
}
