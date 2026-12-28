// Accessibility checks for the app being built: things that make it hard to use
// with a screen reader or hard to see. Settings linked to a variable are left
// alone, since their value isn't known until the app runs.

import { ELEMENT_DEFS } from './elements';
import { contrast, fullTheme } from './theme';
import type { ElementType, Project, UIElement } from './types';

export interface AppIssue {
  /** The element to fix; none for the theme's own colours. */
  elementId?: string;
  screenId?: string;
  message: string;
}

/** Elements people type or pick in, which show no words of their own. */
export const UNLABELLED_TYPES: ElementType[] = ['input', 'number', 'dropdown', 'slider', 'date'];

/** A setting's typed value (or its usual one), and undefined when it's linked. */
function typed(el: UIElement, key: string): unknown {
  const pv = el.props[key];
  if (!pv) return ELEMENT_DEFS[el.type].defaults[key];
  return pv.kind === 'static' ? pv.value : undefined;
}

const empty = (v: unknown) => typeof v === 'string' && !v.trim();

/** Still called what it was added as, such as “Dropdown 2”, which says nothing about it. */
const autoNamed = (el: UIElement) => new RegExp(`^${ELEMENT_DEFS[el.type].label} \\d+$`).test(el.name.trim());

const colour = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);

/** What a screen reader would have nothing to say about. */
function missingWords(el: UIElement): string | null {
  if (UNLABELLED_TYPES.includes(el.type)) {
    if (!empty(typed(el, 'ariaLabel') ?? '') || !autoNamed(el)) return null;
    // A text box is also read by its hint, unless that is still the usual one.
    const hint = el.type === 'input' ? typed(el, 'placeholder') : '';
    if (!empty(hint) && hint !== ELEMENT_DEFS.input.defaults.placeholder) return null;
    return 'has no spoken label. Fill in “Spoken label”, or give it a name that says what it’s for.';
  }
  if (el.type === 'image') {
    const alt = typed(el, 'alt');
    return empty(alt) || alt === ELEMENT_DEFS.image.defaults.alt ? 'has no description of what the picture shows.' : null;
  }
  if (el.type === 'checkbox' || el.type === 'button') return empty(typed(el, 'label')) ? 'has no words on it.' : null;
  if (el.type === 'link') return empty(typed(el, 'text')) ? 'has no words on it.' : null;
  return null;
}

/** Colours that are hard to read (WCAG AA), for an element on the background behind it. */
function faintColour(el: UIElement, behind: string, theme: ReturnType<typeof fullTheme>): string | null {
  if (el.type === 'text') {
    const own = colour(typed(el, 'color'));
    // The theme's text on the theme's background is reported once, for the theme.
    if (!own && behind === theme.background) return null;
    const size = typed(el, 'size');
    const large = size === 'title' || (size === 'large' && typed(el, 'bold') === true);
    return contrast(own ?? theme.text, behind) < (large ? 3 : 4.5) ? 'is hard to read: its colour is too close to the background.' : null;
  }
  // Links and outline buttons are written in the theme's accent colour.
  const accented = el.type === 'link' || (el.type === 'button' && typed(el, 'variant') === 'secondary');
  return accented && contrast(theme.accent, behind) < 4.5 ? 'is hard to read: the accent colour is too close to the background.' : null;
}

export function appIssues(project: Project): AppIssue[] {
  const theme = fullTheme(project.theme);
  const issues: AppIssue[] = [];
  if (contrast(theme.text, theme.background) < 4.5) {
    issues.push({ message: 'The theme’s text colour is too close to its background to read easily.' });
  }
  for (const screen of project.screens) {
    const visit = (el: UIElement, behind: string) => {
      for (const problem of [missingWords(el), faintColour(el, behind, theme)]) {
        if (problem) issues.push({ elementId: el.id, screenId: screen.id, message: `“${el.name}” ${problem}` });
      }
      const inside = el.type === 'container' ? (colour(typed(el, 'background')) ?? behind) : behind;
      el.children.forEach((c) => visit(c, inside));
    };
    visit(screen.root, theme.background);
  }
  return issues;
}
