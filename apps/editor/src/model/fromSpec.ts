// Builds a project from an AppSpec, the description "Describe your app" gets
// back. A model wrote it, so anything that doesn't fit is left out and
// counted, and the result passes the same check as a project file.

import type { AppSpec, SpecSetting } from '@code-blocks/engine/appSpec';
import { coerceTo, isRecord } from '@code-blocks/engine/convert';
import { canConnect, defaultConfig, findPin, getNodeDef, inputPins, outputPins } from '@code-blocks/engine/registry';
import { parseProject } from '@code-blocks/engine/project';
import { DEFAULT_SIZE, tidyGraph } from '../logic/tidy';
import { ELEMENT_DEFS } from './elements';
import { defaultInitial, makeElement, makeProject, makeScreen, newId, nextName } from './factory';
import { canPlaceInside, makeNameLookup } from './tree';
import type { GraphEdge, GraphNode, Project, PropValue, UIElement, Variable } from './types';

const yes = (v: string) => ['true', 'yes', '1'].includes(v.trim().toLowerCase());

/** `value` as the kind of thing `like` is, or undefined when it can't be. */
function typed(value: string, like: unknown): unknown {
  if (typeof like === 'boolean') return yes(value);
  if (typeof like === 'number') return value.trim() === '' || Number.isNaN(Number(value)) ? undefined : Number(value);
  return value;
}

function initialValue(type: Variable['type'], text: string): unknown {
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

export function buildProject(spec: AppSpec): { project: Project; skipped: number } {
  let skipped = 0;
  const project = makeProject(spec.name.trim() || 'My App');

  for (const v of spec.variables) {
    const name = nextName(project.variables.map((x) => x.name), v.name.trim() || 'my value');
    project.variables.push({ id: newId(), name, type: v.type, initial: initialValue(v.type, v.initial) });
  }
  const variable = (name: string) => project.variables.find((v) => v.name.toLowerCase() === name.trim().toLowerCase());

  // Elements, screen by screen. The spec's ids lead to the real ones.
  const elements = new Map<string, UIElement>();
  const names = new Set<string>();
  if (spec.screens.length) project.screens = [];
  for (const s of spec.screens) {
    const screen = makeScreen(nextName(project.screens.map((x) => x.name), s.name.trim() || 'Screen'));
    project.screens.push(screen);
    for (const e of s.elements) {
      if (!ELEMENT_DEFS[e.type]) {
        skipped++;
        continue;
      }
      const name = nextName([...names], e.name.trim() || ELEMENT_DEFS[e.type].label);
      names.add(name);
      const el = makeElement(e.type, name);
      for (const setting of e.settings) if (!applySetting(el, setting, variable)) skipped++;
      const parent = elements.get(e.parent);
      const inside = parent && canPlaceInside(screen.root, parent.id, el) ? parent : screen.root;
      inside.children.push(el);
      elements.set(e.id, el);
    }
  }

  // Blocks, then the wires between them.
  const nodes = new Map<string, GraphNode>();
  /** Spec pin names of "Make record" fields, "f_name", to their real ids. */
  const fieldPins = new Map<string, Map<string, string>>();
  for (const b of spec.blocks) {
    const def = getNodeDef(b.type);
    if (!def) {
      skipped++;
      continue;
    }
    const config: Record<string, unknown> = defaultConfig(def);
    const settings = new Map(b.settings.map((s) => [s.key, s.value]));
    for (const f of def.configFields) {
      const value = settings.get(f.key);
      if (value === undefined) continue;
      settings.delete(f.key);
      let real: unknown;
      if (f.type === 'element') real = elements.get(value)?.id;
      else if (f.type === 'variable') real = variable(value.replace(/^@/, ''))?.id;
      else if (f.type === 'screen') real = project.screens.find((s) => s.name.toLowerCase() === value.trim().toLowerCase())?.id;
      else if (f.type === 'select') real = f.options?.find((o) => o.value === value)?.value;
      else if (f.type === 'number') real = typed(value, 0);
      else if (f.type === 'boolean') real = yes(value);
      else if (f.type === 'fields') {
        const fields = value.split(',').map((n) => n.trim()).filter(Boolean).map((name) => ({ id: newId(), name }));
        fieldPins.set(b.id, new Map(fields.map((x) => [`f_${x.name}`, `f_${x.id}`])));
        real = fields;
      } else real = value;
      if (real === undefined) skipped++;
      else config[f.key] = real;
    }
    // What's left is typed into input pins.
    const pins = inputPins(def, config);
    for (const [key, value] of settings) {
      const id = fieldPins.get(b.id)?.get(key) ?? key;
      const inline = pins.find((p) => p.id === id)?.inline;
      const real = inline && typed(value, inline.type === 'number' ? 0 : inline.type === 'boolean' ? false : '');
      if (real === undefined) skipped++;
      else config[id] = real;
    }
    nodes.set(b.id, { id: newId(), type: b.type, position: { x: 0, y: 0 }, config });
  }

  const edges: GraphEdge[] = [];
  const lookup = makeNameLookup(project);
  for (const w of spec.wires) {
    const source = nodes.get(w.from);
    const target = nodes.get(w.to);
    const sourcePin = fieldPins.get(w.from)?.get(w.fromPin) ?? w.fromPin;
    const targetPin = fieldPins.get(w.to)?.get(w.toPin) ?? w.toPin;
    const out = source && findPin(getNodeDef(source.type)!, 'out', sourcePin, source.config, lookup);
    const into = target && findPin(getNodeDef(target.type)!, 'in', targetPin, target.config);
    // A value goes into one input, and an arrow out leads to one step.
    const taken = edges.some((e) =>
      out?.kind === 'exec' ? e.source === source!.id && e.sourcePin === sourcePin : e.target === target?.id && e.targetPin === targetPin,
    );
    if (!source || !target || source === target || !out || !into || !canConnect(out, into) || taken) {
      skipped++;
      continue;
    }
    edges.push({ id: newId(), source: source.id, sourcePin, target: target.id, targetPin, kind: out.kind });
  }

  const blocks = [...nodes.values()];
  // Nothing is on screen to measure yet, so each block's height is worked out
  // from its rows, generously, to keep blocks from covering each other.
  const heights = new Map(
    blocks.map((n) => {
      const def = getNodeDef(n.type)!;
      const rows = def.configFields.length + inputPins(def, n.config).length + outputPins(def, n.config, lookup).length;
      return [n.id, 70 + 34 * rows];
    }),
  );
  const places = tidyGraph(blocks, edges, (id) => ({ width: DEFAULT_SIZE.width, height: heights.get(id)! }));
  project.graph = { nodes: blocks.map((n) => ({ ...n, position: places[n.id] ?? n.position })), edges };
  return { project: parseProject(project), skipped };
}

/** Puts one setting on an element. False when the element has no such setting or can't take the value. */
function applySetting(el: UIElement, { key, value }: SpecSetting, variable: (name: string) => Variable | undefined): boolean {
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
