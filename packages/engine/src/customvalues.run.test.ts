import { expect, it, vi } from 'vitest';
import { Interpreter } from './interpreter';
import type { GraphNode, LogicGraph } from './graph';

const node = (id: string, type: string, config: Record<string, unknown> = {}): GraphNode => ({ id, type, position: { x: 0, y: 0 }, config });

it('works out a value block’s result when a step reads it', async () => {
  const inputs = [{ id: 'w', name: 'word', type: 'text' }];
  const graph: LogicGraph = {
    nodes: [
      node('d', 'custom.define', { name: 'Echo', inputs, result: 'text', use: 'value' }),
      node('r', 'custom.return'),
      node('e', 'event.screenLoad', { screen: 's' }),
      node('v', 'custom.value', { block: 'd', name: 'Echo', inputs, result: 'text', p_w: 'hi' }),
      node('t', 'action.toast'),
    ],
    edges: [
      { id: '1', source: 'd', sourcePin: 'next', target: 'r', targetPin: 'in', kind: 'exec' },
      { id: '2', source: 'd', sourcePin: 'p_w', target: 'r', targetPin: 'value', kind: 'data' },
      { id: '3', source: 'e', sourcePin: 'next', target: 't', targetPin: 'in', kind: 'exec' },
      { id: '4', source: 'v', sourcePin: 'result', target: 't', targetPin: 'message', kind: 'data' },
    ],
  };
  const toast = vi.fn();
  const onError = vi.fn();
  await new Interpreter(graph, { toast } as never, { onError }).trigger('screenLoad', () => true);
  expect(onError).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledWith('hi');
});
