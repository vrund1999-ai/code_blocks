import { describe, expect, it } from 'vitest';
import { explain, type Story } from './explain';
import { makeElement, makeProject } from './factory';
import type { Project } from './types';

/** A project with a button “Go”, a text “Result” and a number variable “score”. */
function base() {
  const project = makeProject();
  const button = makeElement('button', 'Go');
  const text = makeElement('text', 'Result');
  project.screens[0].root.children.push(button, text);
  project.variables.push({ id: 'score', name: 'score', type: 'number', initial: 0 });
  let y = 0;
  const node = (id: string, type: string, config: Record<string, unknown> = {}) =>
    project.graph.nodes.push({ id, type, position: { x: 0, y: (y += 100) }, config });
  const exec = (source: string, sourcePin: string, target: string) =>
    project.graph.edges.push({ id: `${source}-${target}`, source, sourcePin, target, targetPin: 'in', kind: 'exec' });
  const data = (source: string, sourcePin: string, target: string, targetPin: string) =>
    project.graph.edges.push({ id: `${source}-${target}-${targetPin}`, source, sourcePin, target, targetPin, kind: 'data' });
  return { project, button, text, node, exec, data };
}

/** Each line, indented by two spaces for each level. */
const written = (story: Story) => story.lines.map((l) => '  '.repeat(l.depth) + l.text);

const only = (project: Project) => written(explain(project)[0]);

describe('explain', () => {
  it('writes the steps of an event, with the values that are wired in', () => {
    const { project, button, text, node, exec, data } = base();
    node('click', 'event.click', { element: button.id });
    node('add', 'action.changeVariable', { variable: 'score', amount: 5 });
    node('show', 'action.setText', { element: text.id });
    node('get', 'data.getVariable', { variable: 'score' });
    node('join', 'data.join', { a: 'Score: ' });
    exec('click', 'next', 'add');
    exec('add', 'next', 'show');
    data('get', 'value', 'join', 'b');
    data('join', 'value', 'show', 'text');
    expect(only(project)).toEqual([
      'When “Go” is clicked:',
      '  Add 5 to “score”',
      '  Set the text of “Result” to “Score: ” followed by “score”',
    ]);
    expect(explain(project)[0].blocks).toContain('get');
  });

  it('indents the ways of an “if” and the steps of a loop, then carries on', () => {
    const { project, button, node, exec, data } = base();
    node('click', 'event.click', { element: button.id });
    node('loop', 'flow.repeat', { times: 3 });
    node('if', 'flow.if');
    node('more', 'data.compare', { op: '>', b: '1' });
    node('yes', 'action.toast', { message: 'Big' });
    node('no', 'action.toast', { message: 'Small' });
    node('after', 'action.toast', { message: 'Done' });
    exec('click', 'next', 'loop');
    exec('loop', 'body', 'if');
    exec('if', 'then', 'yes');
    exec('if', 'else', 'no');
    exec('loop', 'done', 'after');
    data('loop', 'count', 'more', 'a');
    data('more', 'value', 'if', 'condition');
    expect(only(project)).toEqual([
      'When “Go” is clicked:',
      '  Do this 3 times:',
      '    If the count is bigger than “1”:',
      '      Show the message “Big”',
      '    Otherwise:',
      '      Show the message “Small”',
      '  Show the message “Done”',
    ]);
  });

  it('names what an earlier step made', () => {
    const { project, node, exec, data } = base();
    project.variables.push({ id: 'tasks', name: 'tasks', type: 'list', initial: [] });
    node('open', 'event.screenLoad', { screen: project.screens[0].id });
    node('load', 'action.loadStorage', { key: 'tasks' });
    node('if', 'flow.if');
    node('keep', 'action.setVariable', { variable: 'tasks' });
    node('drop', 'event.listDelete');
    node('remove', 'action.removeFromList', { variable: 'tasks' });
    exec('open', 'next', 'load');
    exec('load', 'next', 'if');
    exec('if', 'then', 'keep');
    exec('drop', 'next', 'remove');
    data('load', 'found', 'if', 'condition');
    data('load', 'value', 'keep', 'value');
    data('drop', 'index', 'remove', 'index');
    const lines = explain(project).flatMap(written);
    expect(lines).toContain('  If something was saved:');
    expect(lines).toContain('    Set “tasks” to what was loaded');
    expect(lines).toContain('  Remove the item at the deleted item’s position from “tasks”');
  });

  it('says what nothing leads to, and what has no steps yet', () => {
    const { project, button, node } = base();
    node('click', 'event.click', { element: button.id });
    node('lost', 'action.toast', { message: 'Hi' });
    const [empty, stray] = explain(project).map(written);
    expect(empty).toEqual(['When “Go” is clicked:', '  Nothing yet: no blocks are wired to it']);
    expect(stray).toEqual(['Not connected to a start, so these never run:', '  Show the message “Hi”']);
  });

  it('stops where wires lead round in a circle', () => {
    const { project, button, node, exec } = base();
    node('click', 'event.click', { element: button.id });
    node('a', 'action.toast', { message: 'A' });
    exec('click', 'next', 'a');
    exec('a', 'next', 'a');
    expect(only(project)).toEqual(['When “Go” is clicked:', '  Show the message “A”', '  …and round again to “Show a message”']);
  });

  it('has nothing to say about an app with no blocks', () => {
    expect(explain(makeProject())).toEqual([]);
  });
});
