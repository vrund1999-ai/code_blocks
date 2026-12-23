import { describe, expect, it } from 'vitest';
import type { GraphNode, GraphNote } from '../model/types';
import { frameAround, isInside, noteRect, tidyWithNotes } from './notes';
import { DEFAULT_SIZE } from './tidy';

const block = (id: string, x: number, y: number): GraphNode => ({ id, type: 'action.toast', position: { x, y }, config: {} });
const note = (id: string, kind: GraphNote['kind'], x: number, y: number, width: number, height: number): GraphNote => ({
  id,
  kind,
  position: { x, y },
  width,
  height,
  text: '',
});

describe('frames', () => {
  it('hold what is wholly inside them', () => {
    const frame = { x: 0, y: 0, width: 100, height: 100 };
    expect(isInside({ x: 10, y: 10, width: 90, height: 90 }, frame)).toBe(true);
    expect(isInside({ x: 20, y: 10, width: 90, height: 50 }, frame)).toBe(false);
  });

  it('are drawn with room around their blocks and above them for a title', () => {
    const rects = [
      { x: 100, y: 100, width: 50, height: 20 },
      { x: 200, y: 160, width: 50, height: 20 },
    ];
    expect(frameAround(rects)).toEqual({ position: { x: 80, y: 52 }, width: 190, height: 148 });
  });

  it('keep their blocks and notes when the graph is tidied, and leave other comments alone', () => {
    // Two blocks in a frame that aren't wired, and one outside between them.
    const nodes = [block('a', 100, 100), block('b', 100, 600), block('c', 900, 300)];
    const notes = [note('f', 'frame', 50, 50, 600, 800), note('inside', 'note', 400, 100, 200, 100), note('out', 'note', 900, 900, 200, 100)];
    const { positions, sizes } = tidyWithNotes(nodes, [], notes);
    const frame = { ...positions.f, ...sizes.f };
    const rect = (id: string) => ({ ...positions[id], ...DEFAULT_SIZE });
    expect(isInside(rect('a'), frame)).toBe(true);
    expect(isInside(rect('b'), frame)).toBe(true);
    expect(isInside(rect('c'), frame)).toBe(false);
    expect(isInside({ ...noteRect(notes[1]), ...positions.inside }, frame)).toBe(true);
    expect(positions.out).toBeUndefined();
  });
});
