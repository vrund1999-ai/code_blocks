// Suggested fixes for a block that shows a problem. Most problems are a setting
// left empty, or a block in a place it can't work, which need no AI to put
// right. The rest can be described to "Change this app".

import { describable } from '@code-blocks/engine/appSpec';
import { getNodeDef } from '@code-blocks/engine/registry';
import type { ConfigField } from '@code-blocks/engine/types';
import { ELEMENT_DEFS } from './elements';
import { defaultInitial, makeElement, newId, nextElementName, nextName } from './factory';
import { allElements, makeNameLookup } from './tree';
import type { GraphNode, Project, Variable } from './types';
import { describeBlock } from './usage';

/** How many existing things are offered for one empty setting. */
const MOST_CHOICES = 3;

export type Fix =
  /** Changes a copy of the project, so the whole fix is one undo step. */
  { label: string; change: (project: Project) => void } | { label: string; remove: true };

function setting(nodeId: string, key: string, value: unknown) {
  return (project: Project) => {
    const node = project.graph.nodes.find((n) => n.id === nodeId);
    if (node) node.config[key] = value;
  };
}

/** Fixes for a setting that should point at an element, variable, screen or table. */
function pickFixes(project: Project, node: GraphNode, field: ConfigField): Fix[] {
  const value = node.config[field.key];
  const pick = (name: string, id: string): Fix => ({ label: `Use “${name}”`, change: setting(node.id, field.key, id) });
  let choices: { id: string; name: string }[];
  switch (field.type) {
    case 'element': {
      const many = project.screens.length > 1;
      choices = allElements(project)
        .filter((e) => !field.elementTypes || field.elementTypes.includes(e.type))
        .map((e) => ({ id: e.id, name: many ? `${e.name} (${e.screenName})` : e.name }));
      break;
    }
    case 'variable':
      choices = project.variables.filter((v) => !field.variableTypes || field.variableTypes.includes(v.type));
      break;
    case 'screen':
      choices = project.screens;
      break;
    case 'table':
      choices = project.tables;
      break;
    default:
      return [];
  }
  if (choices.some((c) => c.id === value)) return [];
  if (choices.length) return choices.slice(0, MOST_CHOICES).map((c) => pick(c.name, c.id));

  // Nothing to pick: make one.
  if (field.type === 'variable') {
    const type: Variable['type'] = (field.variableTypes?.[0] as Variable['type'] | undefined) ?? 'text';
    const base = { list: 'my list', number: 'my number', boolean: 'my switch', record: 'my record', text: 'my text' }[type];
    const name = nextName(project.variables.map((v) => v.name), base);
    return [
      {
        label: `Make a variable “${name}” and use it`,
        change: (p) => {
          const id = newId();
          p.variables.push({ id, name, type, initial: defaultInitial(type) });
          setting(node.id, field.key, id)(p);
        },
      },
    ];
  }
  const type = field.type === 'element' ? field.elementTypes?.[0] : undefined;
  if (!type) return [];
  const screen = project.screens[0];
  return [
    {
      label: `Add a ${ELEMENT_DEFS[type].label.toLowerCase()} to “${screen.name}” and use it`,
      change: (p) => {
        const el = makeElement(type, nextElementName(p, type));
        p.screens[0].root.children.push(el);
        setting(node.id, field.key, el.id)(p);
      },
    },
  ];
}

/** Names already given to the other blocks of a pair, such as what “Save as” saved. */
function namesUsed(project: Project, type: string, key: string): string[] {
  const names = project.graph.nodes
    .filter((n) => n.type === type)
    .map((n) => String(n.config[key] ?? '').trim())
    .filter(Boolean);
  return [...new Set(names)].slice(0, MOST_CHOICES);
}

/** Blocks that need a name typed, and where an existing one may be found. */
const NAMED: Record<string, { key: string; partner: string; fallback: string }> = {
  'action.saveStorage': { key: 'key', partner: 'action.loadStorage', fallback: 'saved value' },
  'action.loadStorage': { key: 'key', partner: 'action.saveStorage', fallback: 'saved value' },
  'server.form': { key: 'form', partner: 'server.sendForm', fallback: 'contact' },
  'server.sendForm': { key: 'form', partner: 'server.form', fallback: 'contact' },
};

/**
 * One-click fixes for a block that is showing a problem. A block that is fine
 * apart from the problem (say, a loop that never ends) has none.
 */
export function errorFixes(project: Project, nodeId: string): Fix[] {
  const node = project.graph.nodes.find((n) => n.id === nodeId);
  const def = node && getNodeDef(node.type);
  if (!node || !def) return [];

  // These only go wrong by being somewhere they can't work.
  if (node.type === 'flow.stop' || node.type === 'custom.return' || (node.type === 'custom.call' && !node.config.block)) {
    return [{ label: 'Delete this block', remove: true }];
  }
  if (node.type === 'event.timer') {
    return Number(node.config.seconds ?? 1) > 0 ? [] : [{ label: 'Set it to every second', change: setting(nodeId, 'seconds', 1) }];
  }
  const named = NAMED[node.type];
  if (named) {
    if (String(node.config[named.key] ?? '').trim()) return [];
    const used = namesUsed(project, named.partner, named.key);
    return (used.length ? used : [named.fallback]).map((name) => ({ label: `Name it “${name}”`, change: setting(nodeId, named.key, name) }));
  }
  return def.configFields.flatMap((field) => pickFixes(project, node, field));
}

/**
 * What to ask "Change this app" about a problem, or null for blocks it isn't
 * offered (tables, the server, web requests and custom blocks).
 */
export function fixRequest(project: Project, nodeId: string, problem: string): string | null {
  const node = project.graph.nodes.find((n) => n.id === nodeId);
  const def = node && getNodeDef(node.type);
  if (!node || !def || !describable(def)) return null;
  return `Fix the “${describeBlock(node, makeNameLookup(project))}” block (id ${nodeId}). It shows this problem: ${problem}`;
}
