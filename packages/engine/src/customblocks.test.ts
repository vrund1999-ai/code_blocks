import { describe, expect, it } from 'vitest';
import type { GraphEdge, GraphNode, LogicGraph } from './graph';
import { Interpreter } from './interpreter';
import { callConfig, syncCalls } from './nodes/custom';
import { nodesInCategory, suggestBlocks } from './registry';
import { GraphError, type HostApi } from './types';

function run(graph: LogicGraph) {
  const toasts: string[] = [];
  const errors: GraphError[] = [];
  const host = { toast: (m: string) => toasts.push(m), getVar: () => undefined, setVar: () => {} } as unknown as HostApi;
  const done = new Interpreter(graph, host, { onError: (e) => errors.push(e) }).trigger('click', () => true);
  return done.then(() => ({ toasts, errors }));
}

const node = (id: string, type: string, config: Record<string, unknown> = {}, y = 0): GraphNode => ({ id, type, config, position: { x: 0, y } });
const wire = (source: string, sourcePin: string, target: string, targetPin = 'in'): GraphEdge => ({
  id: `${source}.${sourcePin}-${target}.${targetPin}`,
  source,
  sourcePin,
  target,
  targetPin,
  kind: targetPin === 'in' ? 'exec' : 'data',
});

/** “Greet”: takes a name and a number, shows the name and gives back twice the number. */
function greet() {
  const define = node('def', 'custom.define', {
    name: 'Greet',
    inputs: [
      { id: 'who', name: 'who', type: 'text' },
      { id: 'n', name: 'count', type: 'number' },
    ],
    result: 'number',
  });
  const call = (id: string, values: Record<string, unknown>, y = 0) =>
    node(id, 'custom.call', { ...callConfig('def', define.config), ...values }, y);
  const body = [define, node('say', 'action.toast'), node('twice', 'data.math', { op: '*', b: 2 }), node('back', 'custom.return')];
  const bodyWires = [
    wire('def', 'next', 'say'),
    wire('def', 'p_who', 'say', 'message'),
    wire('def', 'p_n', 'twice', 'a'),
    wire('say', 'next', 'back'),
    wire('twice', 'value', 'back', 'value'),
  ];
  return { define, call, body, bodyWires };
}

describe('custom blocks', () => {
  it('run their steps with each use’s own inputs, and give back a result', async () => {
    const { call, body, bodyWires } = greet();
    const { toasts, errors } = await run({
      nodes: [
        node('click', 'event.click', { element: 'button' }),
        call('one', { p_who: 'Ada', p_n: 4 }),
        call('two', { p_who: 'Bo', p_n: 5 }),
        node('show1', 'action.toast'),
        node('show2', 'action.toast'),
        ...body,
      ],
      edges: [
        wire('click', 'next', 'one'),
        wire('one', 'next', 'two'),
        wire('two', 'next', 'show1'),
        wire('show1', 'next', 'show2'),
        wire('one', 'result', 'show1', 'message'),
        wire('two', 'result', 'show2', 'message'),
        ...bodyWires,
      ],
    });
    expect(errors).toEqual([]);
    expect(toasts).toEqual(['Ada', 'Bo', '8', '10']);
  });

  it('stop at “Give back”, and then carry on where they were used', async () => {
    const { call, define } = greet();
    const { toasts } = await run({
      nodes: [node('click', 'event.click', { element: 'button' }), call('use', {}), node('after', 'action.toast', { message: 'after' }), define, node('back', 'custom.return', { value: 1 }), node('never', 'action.toast', { message: 'never' })],
      edges: [wire('click', 'next', 'use'), wire('use', 'next', 'after'), wire('def', 'next', 'back'), wire('def', 'next', 'never')],
    });
    expect(toasts).toEqual(['after']);
  });

  it('say so when they never stop using themselves', async () => {
    const { call, define } = greet();
    const { errors } = await run({
      nodes: [node('click', 'event.click', { element: 'button' }), call('use', {}), define, call('again', {})],
      edges: [wire('click', 'next', 'use'), wire('def', 'next', 'again')],
    });
    expect(errors[0].message).toContain('keeps using itself');
  });

  it('refuse “Give back” outside a block', async () => {
    const { errors } = await run({
      nodes: [node('click', 'event.click', { element: 'button' }), node('back', 'custom.return')],
      edges: [wire('click', 'next', 'back')],
    });
    expect(errors[0].message).toContain('only works in the steps below');
  });

  it('keep their uses up to date, dropping what no longer fits', () => {
    const { call, define } = greet();
    const graph: LogicGraph = {
      nodes: [define, call('use', { p_who: 'Ada', p_n: 4 }), node('x', 'action.toast')],
      edges: [wire('use', 'result', 'x', 'message'), wire('def', 'p_n', 'x', 'title')],
    };
    define.config = { name: 'Hello', inputs: [{ id: 'who', name: 'name', type: 'text' }], result: 'none' };
    syncCalls(graph);
    const use = graph.nodes[1].config;
    expect(use).toMatchObject({ name: 'Hello', result: 'none', p_who: 'Ada' });
    expect(use).not.toHaveProperty('p_n');
    expect(graph.edges).toEqual([]);

    graph.nodes = graph.nodes.filter((n) => n.id !== 'def');
    syncCalls(graph);
    expect(graph.nodes[0].config).not.toHaveProperty('block');
    expect(graph.nodes[0].config.name).toBe('Hello');
  });

  it('are used from the palette’s own entries, not a general “use” block', () => {
    expect(nodesInCategory('custom').map((d) => d.type)).toEqual(['custom.define', 'custom.return']);
    expect(suggestBlocks({ id: 'next', label: '', kind: 'exec' }, 'out').map((s) => s.def.type)).not.toContain('custom.call');
  });
});
