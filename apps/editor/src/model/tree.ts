import type { NameLookup } from '@code-blocks/engine/types';
import { ELEMENT_DEFS } from './elements';
import type { ElementType, Project, Screen, UIElement } from './types';

export function walk(el: UIElement, fn: (el: UIElement, parent: UIElement | null) => void, parent: UIElement | null = null) {
  fn(el, parent);
  for (const c of el.children) walk(c, fn, el);
}

export function findElement(root: UIElement, id: string): UIElement | null {
  if (root.id === id) return root;
  for (const c of root.children) {
    const hit = findElement(c, id);
    if (hit) return hit;
  }
  return null;
}

export function findParent(root: UIElement, id: string): UIElement | null {
  for (const c of root.children) {
    if (c.id === id) return root;
    const hit = findParent(c, id);
    if (hit) return hit;
  }
  return null;
}

export function findInProject(project: Project, id: string): { el: UIElement; screen: Screen } | null {
  for (const screen of project.screens) {
    const el = findElement(screen.root, id);
    if (el) return { el, screen };
  }
  return null;
}

export function collectIds(el: UIElement): string[] {
  const ids: string[] = [];
  walk(el, (e) => ids.push(e.id));
  return ids;
}

export interface ElementRef {
  id: string;
  name: string;
  type: UIElement['type'];
  screenId: string;
  screenName: string;
}

/** Every element in the project except screen roots, for pickers. */
export function allElements(project: Project): ElementRef[] {
  const out: ElementRef[] = [];
  for (const s of project.screens) {
    walk(s.root, (e, parent) => {
      if (parent) out.push({ id: e.id, name: e.name, type: e.type, screenId: s.id, screenName: s.name });
    });
  }
  return out;
}

/** The nearest List that `id` is inside (not counting the element itself). */
export function enclosingList(root: UIElement, id: string): UIElement | null {
  let found: UIElement | null = null;
  const visit = (el: UIElement, list: UIElement | null): boolean => {
    if (el.id === id) {
      found = list;
      return true;
    }
    const inner = el.type === 'list' ? el : list;
    return el.children.some((c) => visit(c, inner));
  };
  visit(root, null);
  return found;
}

export function enclosingListInProject(project: Project, id: string): UIElement | null {
  const found = findInProject(project, id);
  return found ? enclosingList(found.screen.root, id) : null;
}

/**
 * Elements that keep one value per element (what is typed, ticked, or the
 * list's own items) can't be repeated in a List's cards.
 */
export const NOT_IN_LIST_CARDS: ElementType[] = ['input', 'checkbox', 'dropdown', 'number', 'slider', 'date', 'list'];

/** Can `el` (with everything inside it) go inside `parentId`? */
export function canPlaceInside(root: UIElement, parentId: string, el: UIElement | ElementType): boolean {
  const parent = findElement(root, parentId);
  if (!parent || !ELEMENT_DEFS[parent.type].canHaveChildren) return false;
  const inCard = parent.type === 'list' || enclosingList(root, parentId) !== null;
  if (!inCard) return true;
  if (typeof el === 'string') return !NOT_IN_LIST_CARDS.includes(el);
  let ok = true;
  walk(el, (e) => {
    if (NOT_IN_LIST_CARDS.includes(e.type)) ok = false;
  });
  return ok;
}

/** Names for elements, variables and screens, as blocks show them. */
export function makeNameLookup(project: Project): NameLookup {
  return {
    element: (id) => (typeof id === 'string' ? findInProject(project, id)?.el.name : undefined),
    variable: (id) => project.variables.find((v) => v.id === id)?.name,
    screen: (id) => project.screens.find((s) => s.id === id)?.name,
    table: (id) => project.tables.find((t) => t.id === id)?.name,
    inList: (id) => typeof id === 'string' && enclosingListInProject(project, id) !== null,
  };
}

/** A row of the layers panel. */
export interface LayerRow {
  el: UIElement;
  depth: number;
  parentId: string | null;
  /** Inside a List, elements make up the card that repeats for each item. */
  inCard: boolean;
}

/** Has a setting linked to a list item. Outside a List's card, such a setting shows nothing (UX-13). */
export const hasItemLink = (el: UIElement) => Object.values(el.props).some((p) => p.kind === 'item');

/** The layers panel rows that show: every element, minus the insides of collapsed ones. */
export function layerRows(root: UIElement, collapsed: Set<string>): LayerRow[] {
  const rows: LayerRow[] = [];
  const visit = (el: UIElement, depth: number, parentId: string | null, inCard: boolean) => {
    rows.push({ el, depth, parentId, inCard });
    if (collapsed.has(el.id)) return;
    for (const c of el.children) visit(c, depth + 1, el.id, inCard || el.type === 'list');
  };
  visit(root, 0, null, false);
  return rows;
}

/**
 * The elements of `ids` on this screen, in the order they show, leaving out the
 * screen itself and anything inside another of them (it goes along with that one).
 */
export function topElements(root: UIElement, ids: string[]): UIElement[] {
  const wanted = new Set(ids);
  const out: UIElement[] = [];
  const visit = (el: UIElement) => {
    for (const c of el.children) {
      if (wanted.has(c.id)) out.push(c);
      else visit(c);
    }
  };
  visit(root);
  return out;
}

/** Ids of the elements that contain `id`, outermost first. */
export function ancestorIds(root: UIElement, id: string): string[] {
  const parents = new Map<string, string>();
  walk(root, (el, parent) => void (parent && parents.set(el.id, parent.id)));
  const out: string[] = [];
  for (let p = parents.get(id); p; p = parents.get(p)) out.unshift(p);
  return out;
}

/**
 * Where Alt+arrow keys in the Layers panel move an element: up or down among
 * the elements beside it, right into the end of the box above it, or left out
 * of its box, just after it. Undefined when it can't go that way.
 */
export function layerMoveTarget(
  root: UIElement,
  id: string,
  key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight',
): { parentId: string; index: number } | undefined {
  const el = findElement(root, id);
  const parent = findParent(root, id);
  if (!el || !parent) return undefined;
  const i = parent.children.findIndex((c) => c.id === id);
  if (key === 'ArrowUp') return i > 0 ? { parentId: parent.id, index: i - 1 } : undefined;
  if (key === 'ArrowDown') return i < parent.children.length - 1 ? { parentId: parent.id, index: i + 2 } : undefined;
  if (key === 'ArrowRight') {
    const above = parent.children[i - 1];
    return above && canPlaceInside(root, above.id, el) ? { parentId: above.id, index: above.children.length } : undefined;
  }
  const outer = findParent(root, parent.id);
  if (!outer || !canPlaceInside(root, outer.id, el)) return undefined;
  return { parentId: outer.id, index: outer.children.findIndex((c) => c.id === parent.id) + 1 };
}

export interface LayerDrop {
  parentId: string;
  index: number;
  /** Where the Layers panel marks it: above, below or into a row, and how far in. */
  mark: { id: string; where: 'before' | 'after' | 'inside'; depth: number };
}

/**
 * Where something dropped on a Layers row goes. `fraction` is how far down the
 * row the pointer is. A box takes it inside from its middle. Below the last
 * element of a box, moving the pointer left (`wantedDepth`) puts it after the
 * box instead.
 */
export function layerDropTarget(
  root: UIElement,
  overId: string,
  fraction: number,
  wantedDepth: number,
  open: boolean,
): LayerDrop | null {
  const over = findElement(root, overId);
  if (!over) return null;
  let parent = findParent(root, overId);
  // The screen's own row is at the top, so below it is the start of the screen.
  if (!parent) return { parentId: root.id, index: 0, mark: { id: overId, where: 'after', depth: 1 } };

  let depth = ancestorIds(root, overId).length;
  const indexIn = (p: UIElement, el: UIElement) => p.children.findIndex((c) => c.id === el.id);
  const box = ELEMENT_DEFS[over.type].canHaveChildren;
  if (fraction < (box ? 0.25 : 0.5)) {
    return { parentId: parent.id, index: indexIn(parent, over), mark: { id: overId, where: 'before', depth } };
  }
  if (box && fraction <= 0.75) return { parentId: over.id, index: over.children.length, mark: { id: overId, where: 'inside', depth } };
  if (open && over.children.length) return { parentId: over.id, index: 0, mark: { id: overId, where: 'after', depth: depth + 1 } };

  let el = over;
  while (depth > 1 && wantedDepth < depth && indexIn(parent!, el) === parent!.children.length - 1) {
    el = parent!;
    parent = findParent(root, el.id);
    depth -= 1;
  }
  return { parentId: parent!.id, index: indexIn(parent!, el) + 1, mark: { id: overId, where: 'after', depth } };
}
