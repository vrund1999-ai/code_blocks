// Comments and group frames on the logic graph: what is inside a frame, how big
// a frame around some blocks is, and tidying a graph that has them.

import type { GraphEdge, GraphNode, GraphNote } from '../model/types';
import { DEFAULT_SIZE, tidyGraph } from './tidy';

type Point = { x: number; y: number };
type Size = { width: number; height: number };
export type Rect = Point & Size;

export const NOTE_SIZE: Size = { width: 220, height: 110 };
export const FRAME_SIZE: Size = { width: 420, height: 260 };
/** Room between a frame and what it holds; the top also has the title. */
export const FRAME_PAD = { top: 48, side: 20, bottom: 20 };

export const noteRect = (n: GraphNote): Rect => ({ ...n.position, width: n.width, height: n.height });

/** Whether `a` is wholly inside `frame`. */
export const isInside = (a: Rect, frame: Rect) =>
  a.x >= frame.x && a.y >= frame.y && a.x + a.width <= frame.x + frame.width && a.y + a.height <= frame.y + frame.height;

/** The smallest box around `rects`. */
function bounds(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    width: Math.max(...rects.map((r) => r.x + r.width)) - x,
    height: Math.max(...rects.map((r) => r.y + r.height)) - y,
  };
}

/** Where a frame goes to hold `rects`. */
export function frameAround(rects: Rect[]): { position: Point } & Size {
  const b = bounds(rects);
  return {
    position: { x: b.x - FRAME_PAD.side, y: b.y - FRAME_PAD.top },
    width: b.width + FRAME_PAD.side * 2,
    height: b.height + FRAME_PAD.top + FRAME_PAD.bottom,
  };
}

/**
 * ✨ Tidy up with comments on the graph. The blocks in a frame are laid out
 * together and the frame is fitted around them again; notes (and empty frames)
 * in a frame go along with it. Comments outside every frame stay where they are.
 */
export function tidyWithNotes(
  nodes: GraphNode[],
  edges: GraphEdge[],
  notes: GraphNote[],
  sizeOf: (id: string) => Size | undefined = () => undefined,
): { positions: Record<string, Point>; sizes: Record<string, Size> } {
  const size = (id: string) => sizeOf(id) ?? DEFAULT_SIZE;
  // Smallest first, so a frame inside a frame is fitted before the one around it.
  const frames = notes.filter((n) => n.kind === 'frame').sort((a, b) => a.width * a.height - b.width * b.height);
  const held = frames.map((f) => ({
    frame: f,
    blocks: nodes.filter((n) => isInside({ ...n.position, ...size(n.id) }, noteRect(f))).map((n) => n.id),
    notes: notes.filter((n) => n.id !== f.id && isInside(noteRect(n), noteRect(f))).map((n) => n.id),
  }));
  const positions = tidyGraph(nodes, edges, sizeOf, held.map((h) => h.blocks));
  const sizes: Record<string, Size> = {};
  const byId = new Map(notes.map((n) => [n.id, n]));
  const now = (id: string): Rect => {
    const n = byId.get(id)!;
    return { ...(positions[id] ?? n.position), ...(sizes[id] ?? { width: n.width, height: n.height }) };
  };
  const moved = new Set<string>();
  for (const h of held) {
    if (!h.blocks.length) continue;
    const before = bounds(nodes.filter((n) => h.blocks.includes(n.id)).map((n) => ({ ...n.position, ...size(n.id) })));
    const blocks = h.blocks.map((id) => ({ ...positions[id], ...size(id) }));
    const after = bounds(blocks);
    // Notes keep their place next to the blocks.
    for (const id of h.notes) {
      if (byId.get(id)!.kind !== 'note' || moved.has(id)) continue;
      const n = byId.get(id)!;
      positions[id] = { x: n.position.x + after.x - before.x, y: n.position.y + after.y - before.y };
      moved.add(id);
    }
    const fitted = frameAround([...blocks, ...h.notes.map(now)]);
    positions[h.frame.id] = fitted.position;
    sizes[h.frame.id] = { width: fitted.width, height: fitted.height };
  }
  return { positions, sizes };
}
