import type { AppSpec } from '@code-blocks/engine/appSpec';
import { describe, expect, it } from 'vitest';
import { buildProject } from './fromSpec';

const s = (settings: Record<string, string>) => Object.entries(settings).map(([key, value]) => ({ key, value }));

const spec: AppSpec = {
  name: 'Guest list',
  screens: [
    {
      name: 'Home',
      elements: [
        { id: 'box', type: 'input', parent: '', name: 'Name box', settings: s({ placeholder: 'Name' }) },
        { id: 'row', type: 'container', parent: '', name: 'Row', settings: s({ direction: 'row', gap: '4' }) },
        { id: 'add', type: 'button', parent: 'row', name: 'Add', settings: s({ label: 'Add guest' }) },
        { id: 'list', type: 'list', parent: '', name: 'Guests', settings: s({ items: '@guests', showDelete: 'false' }) },
        { id: 'who', type: 'text', parent: 'list', name: 'Who', settings: s({ text: 'item:name' }) },
      ],
    },
  ],
  variables: [{ name: 'guests', type: 'list', initial: '[]' }],
  tables: [],
  blocks: [
    { id: 'click', type: 'event.click', settings: s({ element: 'add' }) },
    { id: 'typed', type: 'data.getInputValue', settings: s({ element: 'box' }) },
    { id: 'rec', type: 'data.makeRecord', settings: s({ fields: 'name, coming', f_coming: 'yes' }) },
    { id: 'push', type: 'action.addToList', settings: s({ variable: 'guests' }) },
  ],
  wires: [
    { from: 'click', fromPin: 'next', to: 'push', toPin: 'in' },
    { from: 'typed', fromPin: 'value', to: 'rec', toPin: 'f_name' },
    { from: 'rec', fromPin: 'value', to: 'push', toPin: 'item' },
  ],
};

describe('building a project from a description', () => {
  it('makes the elements, variables, blocks and wires, linked by real ids', () => {
    const { project, skipped } = buildProject(spec);
    expect(skipped).toBe(0);
    expect(project.name).toBe('Guest list');
    const [box, row, list] = project.screens[0].root.children;
    const [add] = row.children;
    const guests = project.variables[0];
    expect(row.props.gap).toEqual({ kind: 'static', value: 4 });
    expect(list.props.items).toEqual({ kind: 'variable', variableId: guests.id });
    expect(list.props.showDelete).toEqual({ kind: 'static', value: false });
    expect(list.children[0].props.text).toEqual({ kind: 'item', field: 'name' });

    const block = (type: string) => project.graph.nodes.find((n) => n.type === type)!;
    expect(block('event.click').config.element).toBe(add.id);
    expect(block('data.getInputValue').config.element).toBe(box.id);
    expect(block('action.addToList').config.variable).toBe(guests.id);
    const fields = block('data.makeRecord').config.fields as { id: string; name: string }[];
    expect(block('data.makeRecord').config[`f_${fields[1].id}`]).toBe('yes');
    expect(project.graph.edges.map((e) => [e.targetPin, e.kind])).toEqual([
      ['in', 'exec'],
      [`f_${fields[0].id}`, 'data'],
      ['item', 'data'],
    ]);
  });

  it('leaves out what doesn’t fit, and counts it', () => {
    const { project, skipped } = buildProject({
      ...spec,
      blocks: [...spec.blocks, { id: 'odd', type: 'action.fly', settings: [] }],
      wires: [
        ...spec.wires,
        { from: 'click', fromPin: 'next', to: 'nowhere', toPin: 'in' },
        { from: 'click', fromPin: 'sideways', to: 'push', toPin: 'in' },
        // “Then” already leads somewhere.
        { from: 'click', fromPin: 'next', to: 'push', toPin: 'in' },
      ],
    });
    expect(skipped).toBe(4);
    expect(project.graph.edges).toHaveLength(3);
  });
});

describe('laying out the blocks', () => {
  it('leaves room for tall blocks above one another', () => {
    const math = (id: string) => ({ id, type: 'data.math', settings: [] });
    const { project } = buildProject({
      ...spec,
      blocks: [math('a'), math('b'), math('sum')],
      wires: [
        { from: 'a', fromPin: 'value', to: 'sum', toPin: 'a' },
        { from: 'b', fromPin: 'value', to: 'sum', toPin: 'b' },
      ],
    });
    expect(project.graph.edges).toHaveLength(2);
    const [a, b] = project.graph.nodes;
    // One setting and three pins: far taller than a block's usual size.
    expect(Math.abs(a.position.y - b.position.y)).toBeGreaterThanOrEqual(200);
  });
});
