import { describe, expect, it } from 'vitest';
import { errorFixes, fixRequest, type Fix } from './errorFixes';
import { makeElement, makeProject } from './factory';
import type { Project } from './types';

/** A project with one block, `b`. */
function withBlock(type: string, config: Record<string, unknown> = {}): Project {
  const project = makeProject();
  project.graph.nodes.push({ id: 'b', type, position: { x: 0, y: 0 }, config });
  return project;
}

const labels = (fixes: Fix[]) => fixes.map((f) => f.label);

function apply(project: Project, fix: Fix): Project {
  const next = structuredClone(project);
  if ('change' in fix) fix.change(next);
  return next;
}

const configOf = (project: Project) => project.graph.nodes[0].config;

describe('errorFixes', () => {
  it('offers the elements of the right kind, at most three', () => {
    const project = withBlock('event.click');
    project.screens[0].root.children.push(makeElement('text', 'Title'));
    for (const name of ['A', 'B', 'C', 'D']) project.screens[0].root.children.push(makeElement('button', name));
    const fixes = errorFixes(project, 'b');
    expect(labels(fixes)).toEqual(['Use “A”', 'Use “B”', 'Use “C”']);
    expect(configOf(apply(project, fixes[1])).element).toBe(project.screens[0].root.children[2].id);
  });

  it('adds an element when there is none to pick', () => {
    const project = withBlock('event.click');
    const [fix] = errorFixes(project, 'b');
    expect(fix.label).toBe('Add a button to “Home” and use it');
    const next = apply(project, fix);
    const added = next.screens[0].root.children[0];
    expect(added.type).toBe('button');
    expect(configOf(next).element).toBe(added.id);
    expect(errorFixes(next, 'b')).toEqual([]);
  });

  it('makes a variable of the type the block needs', () => {
    const project = withBlock('action.addToList');
    project.variables.push({ id: 'n', name: 'count', type: 'number', initial: 0 });
    const [fix] = errorFixes(project, 'b');
    expect(fix.label).toBe('Make a variable “my list” and use it');
    const next = apply(project, fix);
    expect(next.variables[1]).toMatchObject({ name: 'my list', type: 'list', initial: [] });
    expect(configOf(next).variable).toBe(next.variables[1].id);
  });

  it('replaces a setting that points at something gone', () => {
    const project = withBlock('action.goToScreen', { screen: 'gone' });
    expect(labels(errorFixes(project, 'b'))).toEqual(['Use “Home”']);
  });

  it('names a saved value after the ones being loaded', () => {
    const project = withBlock('action.saveStorage');
    expect(labels(errorFixes(project, 'b'))).toEqual(['Name it “saved value”']);
    project.graph.nodes.push({ id: 'l', type: 'action.loadStorage', position: { x: 0, y: 0 }, config: { key: 'score' } });
    const [fix] = errorFixes(project, 'b');
    expect(fix.label).toBe('Name it “score”');
    expect(configOf(apply(project, fix)).key).toBe('score');
  });

  it('sets a timer that never ticks to every second', () => {
    const project = withBlock('event.timer', { seconds: 0 });
    expect(configOf(apply(project, errorFixes(project, 'b')[0])).seconds).toBe(1);
    expect(errorFixes(withBlock('event.timer'), 'b')).toEqual([]);
  });

  it('offers to delete a block that can’t work where it is', () => {
    expect(errorFixes(withBlock('flow.stop'), 'b')).toEqual([{ label: 'Delete this block', remove: true }]);
  });

  it('has nothing for a block with every setting filled in', () => {
    expect(errorFixes(withBlock('flow.repeat', { times: 100000 }), 'b')).toEqual([]);
  });
});

describe('fixRequest', () => {
  it('names the block and the problem', () => {
    expect(fixRequest(withBlock('flow.repeat'), 'b', 'Too many steps.')).toMatch(/\(id b\).*Too many steps\./);
  });

  it('is nothing for blocks “Change this app” isn’t offered', () => {
    expect(fixRequest(withBlock('action.fetch'), 'b', 'No answer.')).toBeNull();
  });
});
