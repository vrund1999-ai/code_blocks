// The logic graph as stored in a project. Plain JSON-serialisable data, shared
// by the editor and anything else that runs graphs (such as a server).

/** A record is a plain object with named fields, e.g. { name: 'Ada', age: 36 }. */
export type ValueType = 'text' | 'number' | 'boolean' | 'list' | 'record' | 'any';

/** The kinds of UI element a block can point at (used to filter element pickers). */
export type ElementType =
  | 'container'
  | 'text'
  | 'button'
  | 'input'
  | 'image'
  | 'checkbox'
  | 'dropdown'
  | 'number'
  | 'slider'
  | 'date'
  | 'link'
  | 'divider'
  | 'spacer'
  | 'icon'
  | 'list';

export interface GraphNode {
  id: string;
  /** Key into the node registry. */
  type: string;
  position: { x: number; y: number };
  config: Record<string, unknown>;
}

export interface GraphEdge {
  id: string;
  source: string;
  sourcePin: string;
  target: string;
  targetPin: string;
  kind: 'exec' | 'data';
}

/**
 * A comment on the graph: a sticky note, or a titled frame drawn around a
 * group of blocks. Only for people reading the graph; nothing runs them.
 */
export interface GraphNote {
  id: string;
  kind: 'note' | 'frame';
  position: { x: number; y: number };
  width: number;
  height: number;
  /** A note's words, or a frame's title. */
  text: string;
  /** Left out: a note is yellow and a frame grey. */
  color?: NoteColor;
}

export const NOTE_COLORS = ['yellow', 'blue', 'green', 'pink', 'purple', 'grey'] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

export interface LogicGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Comments and group frames; not there when there are none. */
  notes?: GraphNote[];
}
