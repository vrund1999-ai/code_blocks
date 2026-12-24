import type { AppChanges, AppSpec } from '@code-blocks/engine/appSpec';
import { describe, expect, it } from 'vitest';
import { applyChanges } from './applyChanges';
import { buildProject } from './fromSpec';
import { describeProject } from './toSpec';

const s = (settings: Record<string, string>) => Object.entries(settings).map(([key, value]) => ({ key, value }));

const none: AppChanges = {
  summary: '',
  addScreens: [],
  addElements: [],
  changeElements: [],
  removeElements: [],
  moveElements: [],
  addVariables: [],
  addBlocks: [],
  changeBlocks: [],
  removeBlocks: [],
  addWires: [],
  removeWires: [],
};

const spec: AppSpec = {
  name: 'Guests',
  screens: [
    {
      name: 'Home',
      elements: [
        { id: 'box', type: 'input', parent: '', name: 'Name box', settings: s({ placeholder: 'Name' }) },
        { id: 'add', type: 'button', parent: '', name: 'Add', settings: s({ label: 'Add guest' }) },
        { id: 'list', type: 'list', parent: '', name: 'Guests', settings: s({ items: '@guests' }) },
        { id: 'who', type: 'text', parent: 'list', name: 'Who', settings: s({ text: 'item:name' }) },
      ],
    },
  ],
  variables: [{ name: 'guests', type: 'list', initial: '[]' }],
  blocks: [
    { id: 'click', type: 'event.click', settings: s({ element: 'add' }) },
    { id: 'rec', type: 'data.makeRecord', settings: s({ fields: 'name', f_name: 'Ada' }) },
    { id: 'push', type: 'action.addToList', settings: s({ variable: 'guests' }) },
  ],
  wires: [
    { from: 'click', fromPin: 'next', to: 'push', toPin: 'in' },
    { from: 'rec', fromPin: 'value', to: 'push', toPin: 'item' },
  ],
};

/** A built project, with the ids of its parts. */
function guests() {
  const { project } = buildProject(spec);
  const [box, add, list] = project.screens[0].root.children;
  const block = (type: string) => project.graph.nodes.find((n) => n.type === type)!;
  return { project, box, add, list, click: block('event.click'), push: block('action.addToList'), rec: block('data.makeRecord') };
}

describe('describing the open project', () => {
  it('writes it with its own ids, names for variables and fields, and only what was set', () => {
    const { project, add, list, click, push, rec } = guests();
    const outline = describeProject(project);
    const elements = outline.screens[0].elements;
    expect(elements.map((e) => e.name)).toEqual(['Name box', 'Add', 'Guests', 'Who']);
    expect(elements[3]).toMatchObject({ parent: list.id, settings: [{ key: 'text', value: 'item:name' }] });
    expect(elements[1].settings).toEqual([{ key: 'label', value: 'Add guest' }]);
    expect(outline.blocks.find((b) => b.id === click.id)!.settings).toEqual([{ key: 'element', value: add.id }]);
    expect(outline.blocks.find((b) => b.id === rec.id)!.settings).toEqual(s({ fields: 'name', f_name: 'Ada' }));
    expect(outline.blocks.find((b) => b.id === push.id)!.settings).toEqual([{ key: 'variable', value: 'guests' }]);
  });

  it('keeps the settings of web request blocks to itself', () => {
    const { project } = guests();
    project.graph.nodes.push({ id: 'web', type: 'action.fetch', position: { x: 0, y: 0 }, config: { url: 'https://api.example.test?key=secret' } });
    expect(JSON.stringify(describeProject(project))).not.toContain('secret');
  });
});

describe('changing the open project', () => {
  it('changes nothing when there are no edits', () => {
    const { project } = guests();
    expect(applyChanges(project, none)).toEqual({ project, done: [], skipped: 0 });
  });

  it('adds and changes what it’s told, and leaves the rest as it was', () => {
    const { project, add, click, push, rec } = guests();
    project.graph.nodes[0].position = { x: 500, y: 700 };
    const before = structuredClone(project);
    const changed = applyChanges(project, {
      ...none,
      addElements: [{ id: 'clear', type: 'button', parent: '', screen: 'Home', before: add.id, name: 'Clear', settings: s({ label: 'Clear' }) }],
      changeElements: [{ id: add.id, name: '', settings: s({ label: 'Add' }) }],
      addBlocks: [
        { id: 'n1', type: 'event.click', settings: s({ element: 'clear' }) },
        { id: 'n2', type: 'action.setVariable', settings: s({ variable: 'guests', value: '' }) },
      ],
      changeBlocks: [{ id: rec.id, settings: s({ f_name: 'Grace' }) }],
      addWires: [{ from: 'n1', fromPin: 'next', to: 'n2', toPin: 'in' }],
    });
    expect(changed.skipped).toBe(0);
    expect(changed.done).toEqual([
      'Adds Button “Clear” on “Home”',
      'Changes Button “Add”',
      'Adds 2 blocks: When button clicked, Set variable',
      'Changes the block Make record',
    ]);
    const root = changed.project.screens[0].root;
    expect(root.children.map((e) => e.name)).toEqual(['Name box', 'Clear', 'Add', 'Guests']);
    const kept = changed.project.graph.nodes.filter((n) => before.graph.nodes.some((b) => b.id === n.id));
    expect(kept.map((n) => n.position)).toEqual(before.graph.nodes.map((n) => n.position));
    const added = changed.project.graph.nodes.filter((n) => !before.graph.nodes.some((b) => b.id === n.id));
    for (const n of added) expect(n.position.y).toBeGreaterThan(700);
    expect(changed.project.graph.edges.map((e) => e.source)).toContain(added[0].id);
    expect(changed.project.graph.edges.find((e) => e.source === click.id)!.target).toBe(push.id);
    // The open project itself is untouched until the changes are applied.
    expect(project).toEqual(before);
  });

  it('removes elements and blocks, with their wires', () => {
    const { project, list, rec } = guests();
    const who = list.children[0];
    const changed = applyChanges(project, { ...none, removeElements: [list.id, who.id], removeBlocks: [rec.id] });
    expect(changed.done).toEqual(['Removes List “Guests”', 'Removes the block Make record']);
    expect(changed.skipped).toBe(0);
    expect(changed.project.screens[0].root.children).toHaveLength(2);
    expect(changed.project.graph.edges).toHaveLength(1);
  });

  it('moves an element with everything about it, but never into itself', () => {
    const { project, add, list } = guests();
    project.screens[0].root.children[1].props.color = { kind: 'static', value: '#ff0000' };
    const changed = applyChanges(project, {
      ...none,
      moveElements: [
        { id: add.id, screen: 'Home', parent: '', before: project.screens[0].root.children[0].id },
        { id: list.id, screen: 'Home', parent: list.id, before: '' },
      ],
    });
    expect(changed).toMatchObject({ done: ['Moves Button “Add”'], skipped: 1 });
    const [first] = changed.project.screens[0].root.children;
    expect(first).toEqual(project.screens[0].root.children[1]);
    expect(changed.project.screens[0].root.children).toHaveLength(3);
  });

  it('counts edits that don’t fit', () => {
    const { project, click, push } = guests();
    const changed = applyChanges(project, {
      ...none,
      removeElements: ['nothing'],
      changeElements: [{ id: 'nothing', name: 'x', settings: [] }],
      addBlocks: [{ id: 'w', type: 'action.fetch', settings: [] }],
      // “Then” already leads somewhere.
      addWires: [{ from: click.id, fromPin: 'next', to: push.id, toPin: 'in' }],
    });
    expect(changed).toMatchObject({ done: [], skipped: 4 });
  });

  it('can put a step into a chain', () => {
    const { project, click, push } = guests();
    const changed = applyChanges(project, {
      ...none,
      addBlocks: [{ id: 't', type: 'action.toast', settings: s({ message: 'Adding' }) }],
      removeWires: [{ from: click.id, fromPin: 'next', to: push.id, toPin: 'in' }],
      addWires: [
        { from: click.id, fromPin: 'next', to: 't', toPin: 'in' },
        { from: 't', fromPin: 'next', to: push.id, toPin: 'in' },
      ],
    });
    expect(changed.skipped).toBe(0);
    expect(changed.project.graph.edges.filter((e) => e.kind === 'exec')).toHaveLength(2);
  });
});
