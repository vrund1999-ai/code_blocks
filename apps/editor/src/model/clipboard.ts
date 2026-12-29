// Copy and paste: copies of elements and blocks that get fresh ids when
// pasted, so the same copy can be pasted many times, even into another project.

import { blockName } from '@code-blocks/engine/nodes/custom';
import { getNodeDef } from '@code-blocks/engine/registry';
import { isInside, noteRect, type Rect } from '../logic/notes';
import { defaultProps } from './elements';
import { newId, nextName } from './factory';
import { allElements, findInProject, walk } from './tree';
import type { GraphEdge, GraphNode, GraphNote, Project, UIElement } from './types';

export type Clip =
  | { kind: 'elements'; elements: UIElement[] }
  /** Blocks with the wires between them, and comments. `pastes` moves each paste a bit further. */
  | { kind: 'nodes'; nodes: GraphNode[]; edges: GraphEdge[]; notes: GraphNote[]; pastes: number };

/** How far each pasted copy of blocks is moved from the last one. */
export const PASTE_OFFSET = 40;

/**
 * The blocks and comments to copy: the chosen ones, and whatever is inside a
 * chosen group, as dragging the group would take it along.
 */
export function withContents(
  project: Project,
  ids: string[],
  sizeOf: (id: string) => { width: number; height: number },
): { nodes: GraphNode[]; notes: GraphNote[] } {
  const { nodes, notes = [] } = project.graph;
  const chosen = new Set(ids);
  const frames = notes.filter((n) => n.kind === 'frame' && chosen.has(n.id)).map(noteRect);
  const inChosen = (rect: Rect) => frames.some((f) => isInside(rect, f));
  return {
    nodes: nodes.filter((n) => chosen.has(n.id) || inChosen({ ...n.position, ...sizeOf(n.id) })),
    notes: notes.filter((n) => chosen.has(n.id) || inChosen(noteRect(n))),
  };
}

/**
 * How far the `times`-th paste of blocks and comments goes. A group lands below
 * the one copied, so the two never hold each other's blocks.
 */
export function pasteOffset(notes: GraphNote[], times: number): { x: number; y: number } {
  const frames = notes.filter((n) => n.kind === 'frame');
  if (!frames.length) return { x: PASTE_OFFSET * times, y: PASTE_OFFSET * times };
  const height = Math.max(...frames.map((f) => f.position.y + f.height)) - Math.min(...frames.map((f) => f.position.y));
  return { x: 0, y: (height + PASTE_OFFSET) * times };
}

export const cloneNotes = (notes: GraphNote[], offset: { x: number; y: number }): GraphNote[] =>
  notes.map((n) => ({ ...n, id: newId(), position: { x: n.position.x + offset.x, y: n.position.y + offset.y } }));

/** A name for a copy: "Button 1" → "Button 2" (or the next free number), "Card" → "Card 2". */
export function copyName(taken: string[], name: string): string {
  const numbered = /^(.*\S) (\d+)$/.exec(name);
  if (!numbered) return nextName(taken, name);
  const used = new Set(taken);
  let i = Number(numbered[2]) + 1;
  while (used.has(`${numbered[1]} ${i}`)) i++;
  return `${numbered[1]} ${i}`;
}

/**
 * Copies of elements with new ids and unused names ("Say Hello 2"), with
 * settings linked to variables the project doesn't have put back to normal.
 */
export function cloneElements(elements: UIElement[], project: Project): UIElement[] {
  const taken = allElements(project).map((e) => e.name);
  const vars = new Set(project.variables.map((v) => v.id));
  return elements.map((original) => {
    const copy = structuredClone(original);
    walk(copy, (el) => {
      el.id = newId();
      el.name = copyName(taken, el.name);
      taken.push(el.name);
      const defaults = defaultProps(el.type);
      for (const [key, value] of Object.entries(el.props)) {
        if (value.kind === 'variable' && !vars.has(value.variableId)) {
          if (defaults[key]) el.props[key] = defaults[key];
          else delete el.props[key];
        }
      }
    });
    return copy;
  });
}

/**
 * Copies of blocks with new ids, moved by `offset`, keeping only the wires
 * between them. Settings that point at an element, variable, screen or table the
 * project doesn't have are cleared, so the block asks for one again.
 */
export function cloneNodes(
  nodes: GraphNode[],
  edges: GraphEdge[],
  project: Project,
  offset: { x: number; y: number },
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const ids = new Map(nodes.map((n) => [n.id, newId()]));
  const exists = {
    element: (id: unknown) => typeof id === 'string' && findInProject(project, id) !== null,
    variable: (id: unknown) => project.variables.some((v) => v.id === id),
    screen: (id: unknown) => project.screens.some((s) => s.id === id),
    table: (id: unknown) => project.tables.some((t) => t.id === id),
  };
  const blockNames = project.graph.nodes.filter((n) => n.type === 'custom.define').map((n) => blockName(n.config));
  const copies = nodes.map((n) => {
    const config = structuredClone(n.config);
    // A copied definition is a new block with its own name; a call copied
    // along with it uses the copy, and otherwise the block it used before.
    if (n.type === 'custom.define') {
      config.name = copyName(blockNames, blockName(config));
      blockNames.push(config.name as string);
    }
    if (n.type === 'custom.call') {
      const block = String(config.block);
      if (ids.has(block)) config.block = ids.get(block);
      else if (!project.graph.nodes.some((x) => x.id === block && x.type === 'custom.define')) delete config.block;
    }
    for (const f of getNodeDef(n.type)?.configFields ?? []) {
      if ((f.type === 'element' || f.type === 'variable' || f.type === 'screen' || f.type === 'table') && f.key in config) {
        if (!exists[f.type](config[f.key])) delete config[f.key];
      }
    }
    return {
      id: ids.get(n.id)!,
      type: n.type,
      position: { x: n.position.x + offset.x, y: n.position.y + offset.y },
      config,
    };
  });
  const wires = edges
    .filter((e) => ids.has(e.source) && ids.has(e.target))
    .map((e) => ({ ...e, id: newId(), source: ids.get(e.source)!, target: ids.get(e.target)! }));
  return { nodes: copies, edges: wires };
}
