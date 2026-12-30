// The open project written the way the model reads it, for "Change this app".
// Ids are the project's own, so the edits that come back point at real things.

import { isPrivateSetting, type AppSpec, type SpecElement, type SpecSetting } from '@code-blocks/engine/appSpec';
import { blockParams, blockResults, isCall } from '@code-blocks/engine/nodes/custom';
import { getNodeDef } from '@code-blocks/engine/registry';
import { ELEMENT_DEFS } from './elements';
import type { GraphNode, Project, UIElement } from './types';

/** Long values, such as a picture stored in the project, are cut short. */
const LONGEST = 300;
const text = (value: unknown) => {
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  return s.length > LONGEST ? `${s.slice(0, LONGEST)}…` : s;
};

export function describeProject(project: Project): AppSpec {
  const variableName = (id: unknown) => project.variables.find((v) => v.id === id)?.name ?? '';

  const elements: SpecElement[] = [];
  const add = (el: UIElement, parent: string) => {
    const defaults = ELEMENT_DEFS[el.type].defaults as Record<string, unknown>;
    const settings: SpecSetting[] = [];
    for (const [key, prop] of Object.entries(el.props)) {
      if (prop.kind === 'variable') settings.push({ key, value: `@${variableName(prop.variableId)}` });
      else if (prop.kind === 'item') settings.push({ key, value: `item:${prop.field}` });
      else if (prop.value !== defaults[key]) settings.push({ key, value: text(prop.value) });
    }
    elements.push({ id: el.id, type: el.type, parent, name: el.name, settings });
    for (const child of el.children) add(child, el.id);
  };
  const screens = project.screens.map((s) => {
    elements.length = 0;
    for (const child of s.root.children) add(child, '');
    return { name: s.name, elements: [...elements] };
  });

  /** A "Make record" field's pin, or a custom block's input, by its name. */
  const pinName = (node: GraphNode, pin: string) => {
    if (node.type.startsWith('custom.')) {
      const param = blockParams(node.config).find((p) => `p_${p.id}` === pin);
      if (param) return `p_${param.name}`;
      const result = blockResults(node.config).find((p) => `r_${p.id}` === pin);
      if (result) return `r_${result.name}`;
    }
    const fields = getNodeDef(node.type)?.configFields.find((f) => f.type === 'fields');
    const field = fields && ((node.config[fields.key] ?? []) as { id: string; name: string }[]).find((f) => `f_${f.id}` === pin);
    return field ? `f_${field.name}` : pin;
  };

  const blocks = project.graph.nodes.map((n) => {
    const def = getNodeDef(n.type);
    const settings: SpecSetting[] = [];
    if (def) {
      for (const [key, value] of Object.entries(n.config)) {
        const field = def.configFields.find((f) => f.key === key);
        if (value === undefined || value === '' || isPrivateSetting(n.type, key)) continue;
        // A call's name, inputs and result are copies of its definition's.
        if (isCall(n.type) && ['name', 'inputs', 'result', 'resultName', 'results'].includes(key)) continue;
        if (n.type === 'custom.return' && key === 'results') continue;
        if (field?.type === 'table') settings.push({ key, value: project.tables.find((t) => t.id === value)?.name ?? '' });
        else if (field?.type === 'params') {
          settings.push({ key, value: blockParams({ inputs: value }).map((p) => `${p.name}:${p.type}`).join(', ') });
        } else if (field?.type === 'variable') settings.push({ key, value: variableName(value) });
        else if (field?.type === 'screen') settings.push({ key, value: project.screens.find((s) => s.id === value)?.name ?? '' });
        else if (field?.type === 'fields') settings.push({ key, value: (value as { name: string }[]).map((f) => f.name).join(', ') });
        else settings.push({ key: pinName(n, key), value: text(value) });
      }
    }
    return { id: n.id, type: n.type, settings };
  });

  const byId = new Map(project.graph.nodes.map((n) => [n.id, n]));
  const wires = project.graph.edges.flatMap((e) => {
    const from = byId.get(e.source);
    const to = byId.get(e.target);
    return from && to ? [{ from: e.source, fromPin: pinName(from, e.sourcePin), to: e.target, toPin: pinName(to, e.targetPin) }] : [];
  });

  return {
    name: project.name,
    screens,
    variables: project.variables.map((v) => ({ name: v.name, type: v.type, initial: text(JSON.stringify(v.initial)) })),
    tables: project.tables.map((t) => ({
      name: t.name,
      visitors: t.visitors ?? 'read',
      columns: t.columns.map((c) => ({ name: c.name, type: c.type })),
    })),
    blocks,
    wires,
  };
}
