import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../templates';
import { appIssues } from './appChecks';
import { makeElement, makeProject } from './factory';
import { THEME_PRESETS } from './theme';
import type { ElementType, UIElement } from './types';

function project(...els: UIElement[]) {
  const p = makeProject();
  p.screens[0].root.children.push(...els);
  return p;
}
const element = (type: ElementType, name: string, props: Record<string, unknown> = {}) => {
  const el = makeElement(type, name);
  for (const [k, value] of Object.entries(props)) el.props[k] = { kind: 'static', value };
  return el;
};
const messages = (...els: UIElement[]) => appIssues(project(...els)).map((i) => i.message);

describe('accessibility checks', () => {
  it('asks for words where a screen reader would have none', () => {
    expect(messages(element('dropdown', 'Dropdown 1'))).toEqual([expect.stringContaining('“Dropdown 1” has no spoken label')]);
    expect(messages(element('input', 'Text Box 1'))).toHaveLength(1);
    expect(messages(element('image', 'Image 1'), element('button', 'Go', { label: ' ' }))).toHaveLength(2);
  });

  it('is satisfied by a label, a telling name, a hint or a description', () => {
    expect(
      messages(
        element('dropdown', 'Dropdown 1', { ariaLabel: 'Size' }),
        element('slider', 'Volume'),
        element('input', 'Text Box 1', { placeholder: 'Your name' }),
        element('image', 'Image 1', { alt: 'A red bicycle' }),
      ),
    ).toEqual([]);
  });

  it('leaves linked settings alone', () => {
    const image = element('image', 'Image 1');
    image.props.alt = { kind: 'variable', variableId: 'v' };
    expect(messages(image)).toEqual([]);
  });

  it('finds text too faint for the background behind it', () => {
    expect(messages(element('text', 'Note', { color: '#dddddd' }))).toEqual([expect.stringContaining('“Note” is hard to read')]);
    const box = element('container', 'Box', { background: '#111111' });
    box.children.push(element('text', 'Inside'));
    expect(messages(box)).toEqual([expect.stringContaining('“Inside”')]);
  });

  it('reports a faint theme once', () => {
    const p = project(element('text', 'One'), element('text', 'Two'));
    p.theme = { text: '#eeeeee' };
    expect(appIssues(p)).toEqual([{ message: expect.stringContaining('theme’s text colour') }]);
  });

  it('finds nothing in the templates, whatever ready-made theme they use', () => {
    for (const t of TEMPLATES) {
      for (const { theme } of THEME_PRESETS) expect(appIssues({ ...t.create(), theme })).toEqual([]);
    }
  });
});
