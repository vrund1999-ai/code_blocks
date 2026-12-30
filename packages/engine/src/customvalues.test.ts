import { describe, expect, it } from 'vitest';
import { syncCalls } from './nodes/custom';
import { outsideReads } from './outsideReads';
import { getNodeDef, suggestBlocks } from './registry';
import type { GraphEdge, GraphNode, LogicGraph } from './graph';

const node = (id: string, type: string, config: Record<string, unknown> = {}): GraphNode => ({ id, type, position: { x: 0, y: 0 }, config });
const edge = (source: string, sourcePin: string, target: string, targetPin: string, kind: 'exec' | 'data'): GraphEdge => ({
  id: `${source}-${target}-${targetPin}`,
  source,
  sourcePin,
  target,
  targetPin,
  kind,
});

describe('value blocks', () => {
  const define = () => node('d', 'custom.define', { name: 'Double', inputs: [{ id: 'n', name: 'n', type: 'number' }], result: 'number', use: 'value' });

  it('turns calls into value blocks and back, dropping their arrows', () => {
    const graph: LogicGraph = {
      nodes: [define(), node('e', 'event.screenLoad'), node('c', 'custom.call', { block: 'd' }), node('t', 'ui.toast')],
      edges: [edge('e', 'next', 'c', 'in', 'exec'), edge('c', 'next', 't', 'in', 'exec')],
    };
    syncCalls(graph);
    expect(graph.nodes[2].type).toBe('custom.value');
    expect(graph.edges).toEqual([]);
    graph.nodes[0].config.use = 'step';
    syncCalls(graph);
    expect(graph.nodes[2].type).toBe('custom.call');
  });
});

describe('values read from outside a custom block', () => {
  it('flags the reader, looking through value blocks, and not inputs of the block', () => {
    const graph: LogicGraph = {
      nodes: [
        node('loop', 'flow.forEach'),
        node('d', 'custom.define', { inputs: [{ id: 'n', name: 'n', type: 'number' }] }),
        node('sum', 'data.math'),
        node('step', 'ui.toast'),
        node('fine', 'ui.toast'),
      ],
      edges: [
        edge('d', 'next', 'step', 'in', 'exec'),
        edge('step', 'next', 'fine', 'in', 'exec'),
        edge('loop', 'item', 'sum', 'a', 'data'),
        edge('sum', 'result', 'step', 'message', 'data'),
        edge('d', 'p_n', 'fine', 'message', 'data'),
      ],
    };
    expect([...outsideReads(graph).keys()]).toEqual(['sum']);
  });
});

it('offers a value block of your own for a wire that needs a value', () => {
  const own = { def: getNodeDef('custom.value')!, config: { block: 'd', name: 'Double', inputs: [], result: 'number' } };
  const needs = { id: 'text', label: 'Text', kind: 'data' as const, valueType: 'text' as const };
  expect(suggestBlocks(needs, 'in', undefined, [own]).some((s) => s.config?.block === 'd')).toBe(true);
});
