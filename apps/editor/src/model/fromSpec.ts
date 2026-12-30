// Builds a project from an AppSpec, the description "Describe your app" gets
// back. A model wrote it, so anything that doesn't fit is left out and
// counted, and the result passes the same check as a project file.

import type { AppSpec, SpecColumn, SpecElement, SpecSetting, SpecTable } from '@code-blocks/engine/appSpec';
import { coerceTo, isRecord } from '@code-blocks/engine/convert';
import { blockParams, blockResults, callConfig, callType, isCall, PARAM_TYPES, syncReturns, type BlockParam } from '@code-blocks/engine/nodes/custom';
import { canConnect, defaultConfig, findPin, getNodeDef, inputPins, outputPins } from '@code-blocks/engine/registry';
import { parseProject } from '@code-blocks/engine/project';
import { COLUMN_TYPES, ROW_ID, type DataTable } from '@code-blocks/engine/tables';
import { DEFAULT_SIZE, tidyGraph } from '../logic/tidy';
import { ELEMENT_DEFS } from './elements';
import { defaultInitial, makeElement, makeProject, makeScreen, newId, nextName } from './factory';
import { canPlaceInside, makeNameLookup } from './tree';
import type { GraphEdge, GraphNode, Project, PropValue, Screen, UIElement, Variable } from './types';

const yes = (v: string) => ['true', 'yes', '1'].includes(v.trim().toLowerCase());

/** `value` as the kind of thing `like` is, or undefined when it can't be. */
function typed(value: string, like: unknown): unknown {
  if (typeof like === 'boolean') return yes(value);
  if (typeof like === 'number') return value.trim() === '' || Number.isNaN(Number(value)) ? undefined : Number(value);
  return value;
}

export function initialValue(type: Variable['type'], text: string): unknown {
  let value: unknown = text;
  try {
    value = JSON.parse(text);
  } catch {
    // Plain words, not JSON.
  }
  if (value === '' || value === null) return defaultInitial(type);
  if (type === 'record') return isRecord(value) ? value : {};
  return coerceTo(type, value);
}

/** What a block's settings may name. */
export interface Refs {
  element(id: string): string | undefined;
  variable(name: string): string | undefined;
  screen(name: string): string | undefined;
  table(name: string): string | undefined;
  /** A *Define block*, by the id the spec gives it. */
  define(id: string): GraphNode | undefined;
}

export const findVariable = (project: Project, name: string) =>
  project.variables.find((v) => v.name.toLowerCase() === name.trim().toLowerCase());

export const findTable = (project: Project, name: string) =>
  project.tables.find((t) => t.name.trim().toLowerCase() === name.trim().toLowerCase());

export const refsTo = (project: Project, elements: Map<string, UIElement>, nodes: Map<string, GraphNode>): Refs => ({
  element: (id) => elements.get(id)?.id,
  variable: (name) => findVariable(project, name.replace(/^@/, ''))?.id,
  screen: (name) => project.screens.find((s) => s.name.toLowerCase() === name.trim().toLowerCase())?.id,
  table: (name) => findTable(project, name)?.id,
  define: (id) => (nodes.get(id)?.type === 'custom.define' ? nodes.get(id) : undefined),
});

/** Adds a column, unless its name can't be used. Returns whether it did. */
export function addColumn(table: DataTable, { name, type }: SpecColumn): boolean {
  const wanted = name.trim().toLowerCase();
  if (!wanted || wanted === ROW_ID || !COLUMN_TYPES.includes(type)) return false;
  if (table.columns.some((c) => c.name.trim().toLowerCase() === wanted)) return false;
  table.columns.push({ id: newId(), name: name.trim(), type });
  return true;
}

/** Adds a spec's table to the project. Returns it and how many columns didn't fit. */
export function addTable(project: Project, spec: SpecTable): { table: DataTable; skipped: number } {
  const name = nextName(project.tables.map((t) => t.name), spec.name.trim() || 'My table');
  const table: DataTable = { id: newId(), name, columns: [] };
  // Seeing the rows is the default, left out of the file.
  if (spec.visitors !== 'read') table.visitors = spec.visitors;
  const skipped = spec.columns.filter((c) => !addColumn(table, c)).length;
  project.tables.push(table);
  return { table, skipped };
}

type Fields = { id: string; name: string }[];

/** A pin as the spec names it ("f_name" for a "Make record" field, "p_name" for a custom block's input), as the block has it. */
export function pinId(node: GraphNode, pin: string): string {
  if (node.type.startsWith('custom.')) {
    const param = blockParams(node.config).find((p) => `p_${p.name}` === pin);
    if (param) return `p_${param.id}`;
    const result = blockResults(node.config).find((p) => `r_${p.name}` === pin);
    if (result) return `r_${result.id}`;
  }
  const fields = getNodeDef(node.type)?.configFields.find((f) => f.type === 'fields');
  const field = fields && ((node.config[fields.key] ?? []) as Fields).find((f) => `f_${f.name}` === pin);
  return field ? `f_${field.id}` : pin;
}

/** Puts a spec's settings on a block. Returns how many didn't fit. */
export function applyBlockSettings(node: GraphNode, list: SpecSetting[], refs: Refs): number {
  const def = getNodeDef(node.type)!;
  const config = node.config;
  let skipped = 0;
  const settings = new Map(list.map((s) => [s.key, s.value]));
  const called = settings.get('block');
  if (isCall(node.type) && called !== undefined) {
    settings.delete('block');
    const define = refs.define(called);
    if (define) {
      node.type = callType(define.config);
      Object.assign(config, callConfig(define.id, define.config));
    }
    else skipped++;
  }
  for (const f of def.configFields) {
    const value = settings.get(f.key);
    if (value === undefined) continue;
    settings.delete(f.key);
    let real: unknown;
    if (f.type === 'element') real = refs.element(value);
    else if (f.type === 'variable') real = refs.variable(value);
    else if (f.type === 'screen') real = refs.screen(value);
    else if (f.type === 'table') real = refs.table(value);
    else if (f.type === 'params') {
      // "price:number, size:text". An input that stays keeps its id, and so its wires.
      const old = blockParams({ inputs: config[f.key] });
      const params: BlockParam[] = [];
      for (const part of value.split(',').map((p) => p.trim()).filter(Boolean)) {
        const [name, kind = 'text'] = part.split(':').map((x) => x.trim());
        const type = PARAM_TYPES.find((t) => t.value === kind.toLowerCase())?.value;
        if (name && type) params.push({ id: old.find((p) => p.name === name)?.id ?? newId(), name, type });
        else skipped++;
      }
      real = params;
    }
    else if (f.type === 'select') real = f.options?.find((o) => o.value === value)?.value;
    else if (f.type === 'number') real = typed(value, 0);
    else if (f.type === 'boolean') real = yes(value);
    else if (f.type === 'fields') {
      // A field that stays keeps its id, and so its wires.
      const old = (config[f.key] ?? []) as Fields;
      const names = value.split(',').map((n) => n.trim()).filter(Boolean);
      real = names.map((name) => old.find((x) => x.name === name) ?? { id: newId(), name });
    } else real = value;
    if (real === undefined) skipped++;
    else config[f.key] = real;
  }
  // What's left is typed into input pins.
  const pins = inputPins(def, config);
  for (const [key, value] of settings) {
    const id = pinId(node, key);
    const inline = pins.find((p) => p.id === id)?.inline;
    const real = inline && typed(value, inline.type === 'number' ? 0 : inline.type === 'boolean' ? false : '');
    if (real === undefined) skipped++;
    else config[id] = real;
  }
  return skipped;
}

/** Definitions first and calls last, as a call takes its inputs from its definition. */
export function inDefiningOrder<T extends { type: string }>(blocks: T[]): T[] {
  const rank = (b: T) => (b.type === 'custom.define' ? 0 : isCall(b.type) ? 2 : 1);
  return [...blocks].sort((a, b) => rank(a) - rank(b));
}

/** A spec's wires with the arrows first. */
export const arrowsFirst = <W extends { toPin: string }>(wires: W[]) => [...wires].sort((a, b) => Number(b.toPin === 'in') - Number(a.toPin === 'in'));

/** Adds a spec's wire between two blocks. False when it doesn't fit. */
export function addWire(
  edges: GraphEdge[],
  w: AppSpec['wires'][number],
  nodes: Map<string, GraphNode>,
  lookup: ReturnType<typeof makeNameLookup>,
): boolean {
  const source = nodes.get(w.from);
  const target = nodes.get(w.to);
  if (!source || !target || source === target) return false;
  const sourcePin = pinId(source, w.fromPin);
  const targetPin = pinId(target, w.toPin);
  const out = findPin(getNodeDef(source.type)!, 'out', sourcePin, source.config, lookup);
  const into = findPin(getNodeDef(target.type)!, 'in', targetPin, target.config);
  if (!out || !into || !canConnect(out, into)) return false;
  // A value goes into one input, and an arrow out leads to one step.
  const taken = edges.some((e) =>
    out.kind === 'exec' ? e.source === source.id && e.sourcePin === sourcePin : e.target === target.id && e.targetPin === targetPin,
  );
  if (taken) return false;
  edges.push({ id: newId(), source: source.id, sourcePin, target: target.id, targetPin, kind: out.kind });
  return true;
}

/**
 * Tidied positions for blocks nothing has measured yet: each one's height is
 * worked out from its rows, generously, to keep them from covering each other.
 */
export function layOut(blocks: GraphNode[], edges: GraphEdge[], lookup: ReturnType<typeof makeNameLookup>) {
  const heights = new Map(
    blocks.map((n) => {
      const def = getNodeDef(n.type)!;
      const rows = def.configFields.length + inputPins(def, n.config).length + outputPins(def, n.config, lookup).length;
      return [n.id, 70 + 34 * rows];
    }),
  );
  return { places: tidyGraph(blocks, edges, (id) => ({ width: DEFAULT_SIZE.width, height: heights.get(id)! })), heights };
}

export function buildProject(spec: AppSpec): { project: Project; skipped: number } {
  let skipped = 0;
  const project = makeProject(spec.name.trim() || 'My App');

  for (const v of spec.variables) {
    const name = nextName(project.variables.map((x) => x.name), v.name.trim() || 'my value');
    project.variables.push({ id: newId(), name, type: v.type, initial: initialValue(v.type, v.initial) });
  }

  for (const t of spec.tables) skipped += addTable(project, t).skipped;

  // Elements, screen by screen. The spec's ids lead to the real ones.
  const elements = new Map<string, UIElement>();
  const names = new Set<string>();
  if (spec.screens.length) project.screens = [];
  for (const s of spec.screens) {
    const screen = makeScreen(nextName(project.screens.map((x) => x.name), s.name.trim() || 'Screen'));
    project.screens.push(screen);
    for (const e of s.elements) skipped += addElement(project, screen, e, elements, names);
  }

  // Blocks, then the wires between them.
  const nodes = new Map<string, GraphNode>();
  const refs = refsTo(project, elements, nodes);
  for (const b of inDefiningOrder(spec.blocks)) {
    const def = getNodeDef(b.type);
    if (!def) {
      skipped++;
      continue;
    }
    const node = { id: newId(), type: b.type, position: { x: 0, y: 0 }, config: defaultConfig(def) };
    skipped += applyBlockSettings(node, b.settings, refs);
    nodes.set(b.id, node);
  }
  const edges: GraphEdge[] = [];
  const lookup = makeNameLookup(project);
  for (const w of arrowsFirst(spec.wires)) {
    if (w.toPin !== 'in') syncReturns({ nodes: [...nodes.values()], edges });
    if (!addWire(edges, w, nodes, lookup)) skipped++;
  }
  syncReturns({ nodes: [...nodes.values()], edges });

  const blocks = [...nodes.values()];
  const { places } = layOut(blocks, edges, lookup);
  project.graph = { nodes: blocks.map((n) => ({ ...n, position: places[n.id] ?? n.position })), edges };
  return { project: parseProject(project), skipped };
}

/**
 * Adds a spec's element to a screen, above the element `before` or at the end.
 * Returns how much of it didn't fit.
 */
export function addElement(
  project: Project,
  screen: Screen,
  e: SpecElement,
  elements: Map<string, UIElement>,
  names: Set<string>,
  before = '',
): number {
  if (!ELEMENT_DEFS[e.type]) return 1;
  let skipped = 0;
  const name = nextName([...names], e.name.trim() || ELEMENT_DEFS[e.type].label);
  names.add(name);
  const el = makeElement(e.type, name);
  for (const setting of e.settings) if (!applySetting(el, setting, (n) => findVariable(project, n))) skipped++;
  const parent = elements.get(e.parent);
  const inside = parent && canPlaceInside(screen.root, parent.id, el) ? parent : screen.root;
  const at = inside.children.findIndex((c) => c.id === elements.get(before)?.id);
  inside.children.splice(at < 0 ? inside.children.length : at, 0, el);
  elements.set(e.id, el);
  return skipped;
}

/** Puts one setting on an element. False when the element has no such setting or can't take the value. */
export function applySetting(el: UIElement, { key, value }: SpecSetting, variable: (name: string) => Variable | undefined): boolean {
  const def = ELEMENT_DEFS[el.type];
  if (!Object.hasOwn(def.defaults, key) && !def.fields.some((f) => f.key === key)) return false;
  const field = def.fields.find((f) => f.key === key);
  let prop: PropValue | undefined;
  if (field?.bindable && value.startsWith('@')) {
    const v = variable(value.slice(1));
    if (v && (v.type === field.bindable || field.bindable === 'text')) prop = { kind: 'variable', variableId: v.id };
  } else if (field?.bindable && value.startsWith('item:')) {
    prop = { kind: 'item', field: value.slice('item:'.length) };
  } else if (!field?.bindOnly) {
    const real = typed(value, field?.type === 'number' || typeof def.defaults[key] === 'number' ? 0 : def.defaults[key]);
    const allowed = !field?.options || field.options.some((o) => o.value === real);
    if (real !== undefined && allowed) prop = { kind: 'static', value: real };
  }
  if (!prop) return false;
  el.props[key] = prop;
  return true;
}
