import { describe, expect, it, vi } from 'vitest';
import { Interpreter } from './interpreter';
import { syncCalls } from './nodes/custom';
import { getNodeDef, outputPins } from './registry';
import type { GraphEdge, GraphNode, LogicGraph } from './graph';

const node = (id: string, type: string, config: Record<string, unknown> = {}): GraphNode => ({ id, type, position: { x: 0, y: 0 }, config });
const edge = (source: string, sourcePin: string, target: string, targetPin: string, kind: 'exec' | 'data' = 'data'): GraphEdge => ({
  id: `${source}-${sourcePin}-${target}-${targetPin}`,
  source,
  sourcePin,
  target,
  targetPin,
  kind,
});

const results = [{ id: 'len', name: 'count', type: 'number' }];
const define = () => node('d', 'custom.define', { name: 'Split', result: 'text', resultName: 'first', results });

/** “When the screen opens” → Split → a toast for each of its two results. */
const graph = (): LogicGraph => ({
  nodes: [
    define(),
    node('r', 'custom.return', { value: 'Ada' }),
    node('e', 'event.screenLoad', { screen: 's' }),
    node('c', 'custom.call', { block: 'd' }),
    node('t1', 'action.toast'),
    node('t2', 'action.toast'),
  ],
  edges: [
    edge('d', 'next', 'r', 'in', 'exec'),
    edge('e', 'next', 'c', 'in', 'exec'),
    edge('c', 'next', 't1', 'in', 'exec'),
    edge('t1', 'next', 't2', 'in', 'exec'),
    edge('c', 'result', 't1', 'message'),
    edge('c', 'r_len', 't2', 'message'),
  ],
});

describe('a custom block with several results', () => {
  it('gives “Give back” an input, and its uses an output, for each', () => {
    const g = graph();
    syncCalls(g);
    const [, give, , call] = g.nodes;
    expect(give.config.results).toEqual(results);
    expect(outputPins(getNodeDef('custom.call')!, call.config, { element: () => undefined, variable: () => undefined, screen: () => undefined, inList: () => false }).map((p) => [p.id, p.label])).toEqual([
      ['next', ''],
      ['result', 'first'],
      ['r_len', 'count'],
    ]);
    expect(g.edges).toHaveLength(6);
  });

  it('hands each result to the step wired to it', async () => {
    const g = graph();
    g.nodes[1].config.r_len = 3;
    syncCalls(g);
    const toast = vi.fn();
    const onError = vi.fn();
    await new Interpreter(g, { toast } as never, { onError }).trigger('screenLoad', () => true);
    expect(onError).not.toHaveBeenCalled();
    expect(toast.mock.calls.map((c) => c[0])).toEqual(['Ada', '3']);
  });

  it('drops the wires and typed values of a result that is removed', () => {
    const g = graph();
    g.nodes[1].config.r_len = 3;
    syncCalls(g);
    g.nodes[0].config.results = [];
    syncCalls(g);
    expect(g.nodes[1].config).not.toHaveProperty('r_len');
    expect(g.edges.map((e) => e.sourcePin)).not.toContain('r_len');
    expect(g.edges).toHaveLength(5);
  });

  it('leaves an unwired “Give back” as it was', () => {
    const g = graph();
    g.nodes[1].config.r_len = 3;
    syncCalls(g);
    g.edges = g.edges.filter((e) => e.target !== 'r');
    syncCalls(g);
    expect(g.nodes[1].config).toMatchObject({ results, r_len: 3 });
  });
});
