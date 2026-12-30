// Finds steps inside a custom block that read a value made by a step outside it.
// A block's steps run on their own, so such a wire carries nothing.

import type { GraphEdge, LogicGraph } from './graph';
import { getNodeDef } from './registry';

export function outsideReads(graph: LogicGraph): Map<string, string> {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const arrows = new Map<string, string[]>();
  const into = new Map<string, GraphEdge[]>();
  for (const e of graph.edges) {
    if (e.kind === 'exec') arrows.set(e.source, [...(arrows.get(e.source) ?? []), e.target]);
    else into.set(e.target, [...(into.get(e.target) ?? []), e]);
  }
  const found = new Map<string, string>();
  for (const define of graph.nodes) {
    if (define.type !== 'custom.define') continue;
    const inside = new Set([define.id]);
    for (const id of inside) for (const next of arrows.get(id) ?? []) inside.add(next);
    for (const step of inside) {
      // The value blocks feeding a step are worked out with it, so look through them.
      const seen = new Set([step]);
      for (const id of seen) {
        for (const wire of into.get(id) ?? []) {
          const source = byId.get(wire.source);
          if (!source) continue;
          if (getNodeDef(source.type)?.evaluate) seen.add(source.id);
          else if (!inside.has(source.id)) {
            found.set(id, 'This reads a value from outside your block, where it gets nothing. Add it as an input of the block instead.');
          }
        }
      }
    }
  }
  return found;
}
