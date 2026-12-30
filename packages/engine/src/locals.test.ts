import { describe, expect, it } from 'vitest';
import type { GraphEdge, GraphNode } from './graph';
import { Interpreter } from './interpreter';
import { callConfig } from './nodes/custom';
import type { HostApi } from './types';

const node = (id: string, type: string, config: Record<string, unknown> = {}): GraphNode => ({ id, type, config, position: { x: 0, y: 0 } });
const then = (source: string, target: string): GraphEdge => ({ id: `${source}>${target}`, source, sourcePin: 'next', target, targetPin: 'in', kind: 'exec' });
const value = (source: string, target: string, targetPin: string): GraphEdge => ({ id: `${source}:${target}.${targetPin}`, source, sourcePin: 'value', target, targetPin, kind: 'data' });

async function run(nodes: GraphNode[], edges: GraphEdge[]) {
  const said: string[] = [];
  const errors: string[] = [];
  const host = { toast: (m: string) => void said.push(m) } as unknown as HostApi;
  const interpreter = new Interpreter({ nodes, edges }, host, { onError: (e) => void errors.push(e.message) });
  await interpreter.runEvent('start');
  return { said, errors };
}

const start = node('start', 'event.screenLoad', { screen: 's' });
const set = (id: string, name: string, v: string) => node(id, 'action.setLocal', { name, value: v });
const get = (id: string, name: string) => node(id, 'data.getLocal', { name });
const say = (id: string) => node(id, 'action.toast', { message: '' });

describe('local variables', () => {
  it('keeps a value for later in the run, whatever the capitals', async () => {
    const out = await run(
      [start, set('s', 'Total', '5'), get('g', ' total '), say('t')],
      [then('start', 's'), then('s', 't'), value('g', 't', 'message')],
    );
    expect(out).toEqual({ said: ['5'], errors: [] });
  });

  it('says so when nothing has set it', async () => {
    const out = await run([start, get('g', 'totl'), say('t')], [then('start', 't'), value('g', 't', 'message')]);
    expect(out.errors).toEqual(['No local variable called “totl” has been set yet in this run.']);
  });

  it('gives each use of a custom block its own', async () => {
    const define = { name: 'Greet', inputs: [], result: 'none' };
    const out = await run(
      [
        start,
        set('s', 'x', 'outer'),
        node('call', 'custom.call', callConfig('def', define)),
        get('g', 'x'),
        say('t'),
        node('def', 'custom.define', define),
        set('in', 'x', 'inner'),
        get('g2', 'x'),
        say('t2'),
      ],
      [
        then('start', 's'),
        then('s', 'call'),
        then('call', 't'),
        value('g', 't', 'message'),
        then('def', 'in'),
        then('in', 't2'),
        value('g2', 't2', 'message'),
      ],
    );
    expect(out).toEqual({ said: ['inner', 'outer'], errors: [] });
  });
});
