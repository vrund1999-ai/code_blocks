import { describe, expect, it } from 'vitest';
import type { GraphEdge, GraphNode } from './graph';
import { Interpreter } from './interpreter';
import { GraphError, type HostApi } from './types';

const node = (id: string, type: string, config: Record<string, unknown> = {}, y = 0): GraphNode => ({ id, type, config, position: { x: 0, y } });
const wire = (source: string, sourcePin: string, target: string, targetPin = 'in'): GraphEdge => ({
  id: `${source}.${sourcePin}-${target}.${targetPin}`,
  source,
  sourcePin,
  target,
  targetPin,
  kind: targetPin === 'in' ? 'exec' : 'data',
});

/** Runs the graph from its “click” block, with one number variable, “n”, starting at 0. */
async function run(nodes: GraphNode[], edges: GraphEdge[]) {
  const vars: Record<string, unknown> = { n: 0 };
  const toasts: string[] = [];
  const errors: GraphError[] = [];
  const host = {
    toast: (m: string) => toasts.push(m),
    getVar: (id: string) => vars[id],
    setVar: (id: string, v: unknown) => void (vars[id] = v),
  } as unknown as HostApi;
  await new Interpreter({ nodes: [node('click', 'event.click', { element: 'b' }), ...nodes], edges }, host, {
    onError: (e) => errors.push(e),
  }).trigger('click', () => true);
  return { n: vars.n, toasts, errors: errors.map((e) => e.message) };
}

/** A “Repeat while n < 3” block whose steps are up to the test. */
const counting = () => ({
  nodes: [node('while', 'flow.while'), node('get', 'data.getVariable', { variable: 'n' }), node('less', 'data.compare', { op: '<', b: 3 })],
  edges: [wire('click', 'next', 'while'), wire('get', 'value', 'less', 'a'), wire('less', 'value', 'while', 'condition')],
});

describe('Repeat while', () => {
  it('checks the condition again each round, then goes on', async () => {
    const { nodes, edges } = counting();
    const result = await run(
      [...nodes, node('add', 'action.changeVariable', { variable: 'n' }), node('after', 'action.toast', { message: 'done' })],
      [...edges, wire('while', 'body', 'add'), wire('while', 'done', 'after')],
    );
    expect(result).toEqual({ n: 3, toasts: ['done'], errors: [] });
  });

  it('runs nothing when the condition starts false', async () => {
    const result = await run(
      [node('while', 'flow.while'), node('say', 'action.toast', { message: 'x' })],
      [wire('click', 'next', 'while'), wire('while', 'body', 'say')],
    );
    expect(result.toasts).toEqual([]);
  });

  it.each([true, false])('is stopped with an error when it never ends (with steps inside: %s)', async (withSteps) => {
    const result = await run(
      [node('while', 'flow.while', { condition: true }), node('say', 'action.wait', { seconds: 0 })],
      [wire('click', 'next', 'while'), ...(withSteps ? [wire('while', 'body', 'say')] : [])],
    );
    if (!withSteps) expect(result.errors).toEqual(['Your logic ran too many steps. Is there a loop that never ends?']);
    else expect(result.errors).toHaveLength(1);
  });
});

describe('Stop loop', () => {
  it('ends the loop it’s in, skipping the steps after it, and carries on with “When done”', async () => {
    const result = await run(
      [
        node('rep', 'flow.repeat', { times: 10 }),
        node('add', 'action.changeVariable', { variable: 'n' }),
        node('stop', 'flow.stop'),
        node('skipped', 'action.toast', { message: 'skipped' }, 100),
        node('after', 'action.toast', { message: 'done' }),
      ],
      [wire('click', 'next', 'rep'), wire('rep', 'body', 'add'), wire('add', 'next', 'stop'), wire('add', 'next', 'skipped'), wire('rep', 'done', 'after')],
    );
    expect(result).toEqual({ n: 1, toasts: ['done'], errors: [] });
  });

  it('only ends the inner of two loops', async () => {
    const result = await run(
      [
        node('outer', 'flow.repeat', { times: 3 }),
        node('inner', 'flow.repeat', { times: 5 }),
        node('stop', 'flow.stop'),
        node('add', 'action.changeVariable', { variable: 'n' }),
      ],
      [wire('click', 'next', 'outer'), wire('outer', 'body', 'inner'), wire('inner', 'body', 'stop'), wire('inner', 'done', 'add')],
    );
    expect(result).toMatchObject({ n: 3, errors: [] });
  });

  it('says so when it isn’t in a loop', async () => {
    const result = await run([node('stop', 'flow.stop')], [wire('click', 'next', 'stop')]);
    expect(result.errors).toEqual(['“Stop loop” only works in the steps inside a loop.']);
  });
});
