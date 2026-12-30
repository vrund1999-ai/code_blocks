// Makes the edits "Change this app" got back, on a copy of the project. Only
// what an edit names is touched, and what was done is listed for the person to
// accept.

import type { AppChanges } from '@code-blocks/engine/appSpec';
import { syncCalls, syncReturns } from '@code-blocks/engine/nodes/custom';
import { parseProject } from '@code-blocks/engine/project';
import { defaultConfig, getNodeDef } from '@code-blocks/engine/registry';
import { ELEMENT_DEFS } from './elements';
import { makeScreen, newId, nextName } from './factory';
import {
  addColumn,
  addElement,
  addTable,
  addWire, arrowsFirst,
  applyBlockSettings,
  applySetting,
  findTable,
  findVariable,
  inDefiningOrder,
  initialValue,
  layOut,
  pinId,
  refsTo,
} from './fromSpec';
import { canPlaceInside, collectIds, findParent, makeNameLookup, walk } from './tree';
import type { GraphNode, Project, UIElement } from './types';

export interface Changed {
  project: Project;
  /** Each change made, in plain words. */
  done: string[];
  /** How many edits didn't fit. */
  skipped: number;
}

export function applyChanges(current: Project, changes: AppChanges): Changed {
  const project = structuredClone(current);
  const done: string[] = [];
  let skipped = 0;

  const elements = new Map<string, UIElement>();
  const names = new Set<string>();
  for (const s of project.screens) {
    walk(s.root, (el) => {
      elements.set(el.id, el);
      names.add(el.name);
    });
  }
  const label = (el: UIElement) => `${ELEMENT_DEFS[el.type].label} “${el.name}”`;

  /** Gone already, such as inside a Box that was removed. */
  const goneElements = new Set<string>();
  for (const id of changes.removeElements) {
    if (goneElements.has(id)) continue;
    const el = elements.get(id);
    const parent = el && project.screens.map((s) => findParent(s.root, id)).find(Boolean);
    if (!el || !parent) {
      skipped++;
      continue;
    }
    parent.children = parent.children.filter((c) => c.id !== id);
    walk(el, (gone) => {
      goneElements.add(gone.id);
      elements.delete(gone.id);
      names.delete(gone.name);
    });
    done.push(`Removes ${label(el)}`);
  }

  for (const v of changes.addVariables) {
    if (findVariable(project, v.name)) continue;
    const name = nextName(project.variables.map((x) => x.name), v.name.trim() || 'my value');
    project.variables.push({ id: newId(), name, type: v.type, initial: initialValue(v.type, v.initial) });
    done.push(`Adds the variable “${name}”`);
  }

  /** Said in the list, as it decides who sees the rows once the app is published. */
  const seen = { read: 'visitors can see its rows', 'read-add': 'visitors can see and add rows', add: 'visitors can only add rows' };
  for (const t of changes.addTables) {
    if (findTable(project, t.name)) {
      skipped++;
      continue;
    }
    const added = addTable(project, t);
    skipped += added.skipped;
    done.push(`Adds the table “${added.table.name}” (${seen[added.table.visitors ?? 'read']})`);
  }

  for (const c of changes.addColumns) {
    const table = findTable(project, c.table);
    if (table && addColumn(table, c)) done.push(`Adds the column “${c.name.trim()}” to the table “${table.name}”`);
    else skipped++;
  }

  for (const s of changes.addScreens) {
    const name = nextName(project.screens.map((x) => x.name), s.name.trim() || 'Screen');
    project.screens.push(makeScreen(name));
    done.push(`Adds the screen “${name}”`);
  }

  for (const e of changes.addElements) {
    const screen = project.screens.find((s) => s.name.toLowerCase() === e.screen.trim().toLowerCase());
    if (!screen) {
      skipped++;
      continue;
    }
    skipped += addElement(project, screen, e, elements, names, e.before);
    const added = elements.get(e.id);
    if (added) done.push(`Adds ${label(added)} on “${screen.name}”`);
  }

  for (const c of changes.changeElements) {
    const el = elements.get(c.id);
    if (!el) {
      skipped++;
      continue;
    }
    const before = JSON.stringify([el.name, el.props]);
    if (c.name.trim() && c.name.trim() !== el.name) {
      names.delete(el.name);
      el.name = nextName([...names], c.name.trim());
      names.add(el.name);
    }
    for (const setting of c.settings) if (!applySetting(el, setting, (n) => findVariable(project, n))) skipped++;
    if (JSON.stringify([el.name, el.props]) !== before) done.push(`Changes ${label(el)}`);
  }

  for (const m of changes.moveElements) {
    const el = elements.get(m.id);
    const from = el && project.screens.map((s) => findParent(s.root, m.id)).find(Boolean);
    const screen = project.screens.find((s) => s.name.toLowerCase() === m.screen.trim().toLowerCase());
    const target = m.parent ? elements.get(m.parent) : screen?.root;
    // The screen check also keeps a Box from going inside itself.
    if (!el || !from || !screen || !target || collectIds(el).includes(target.id) || !canPlaceInside(screen.root, target.id, el)) {
      skipped++;
      continue;
    }
    from.children = from.children.filter((c) => c !== el);
    const at = target.children.findIndex((c) => c.id === elements.get(m.before)?.id);
    target.children.splice(at < 0 ? target.children.length : at, 0, el);
    done.push(`Moves ${label(el)}`);
  }

  const nodes = new Map<string, GraphNode>(project.graph.nodes.map((n) => [n.id, n]));
  const blockName = (n: GraphNode) => getNodeDef(n.type)?.label ?? n.type;
  const listed = (verb: string, blocks: GraphNode[]) => {
    if (blocks.length) done.push(`${verb} ${blocks.length === 1 ? 'the block' : `${blocks.length} blocks:`} ${blocks.map(blockName).join(', ')}`);
  };

  // Wires go before the blocks they join, while their pins can still be named.
  let edges = [...project.graph.edges];
  let rewired = 0;
  for (const w of changes.removeWires) {
    const source = nodes.get(w.from);
    const target = nodes.get(w.to);
    const gone = source && target && edges.find(
      (e) => e.source === source.id && e.target === target.id && e.sourcePin === pinId(source, w.fromPin) && e.targetPin === pinId(target, w.toPin),
    );
    if (!gone) skipped++;
    else {
      edges = edges.filter((e) => e !== gone);
      rewired++;
    }
  }

  const removed: GraphNode[] = [];
  for (const id of changes.removeBlocks) {
    const node = nodes.get(id);
    if (!node) {
      skipped++;
      continue;
    }
    nodes.delete(id);
    removed.push(node);
    edges = edges.filter((e) => e.source !== id && e.target !== id);
  }
  listed('Removes', removed);

  const refs = refsTo(project, elements, nodes);
  const added: GraphNode[] = [];
  for (const b of inDefiningOrder(changes.addBlocks)) {
    const def = getNodeDef(b.type);
    if (!def || nodes.has(b.id)) {
      skipped++;
      continue;
    }
    const node = { id: newId(), type: b.type, position: { x: 0, y: 0 }, config: defaultConfig(def) };
    skipped += applyBlockSettings(node, b.settings, refs);
    nodes.set(b.id, node);
    added.push(node);
  }
  listed('Adds', added);

  const altered: GraphNode[] = [];
  for (const c of changes.changeBlocks) {
    const node = nodes.get(c.id);
    const def = node && getNodeDef(node.type);
    if (!node || !def) {
      skipped++;
      continue;
    }
    const before = JSON.stringify(node.config);
    skipped += applyBlockSettings(node, c.settings, refs);
    if (JSON.stringify(node.config) !== before) altered.push(node);
  }
  listed('Changes', altered);

  // Calls take on their definition's inputs before anything is wired to them.
  const graph = { nodes: [...nodes.values()], edges };
  syncCalls(graph);
  edges = graph.edges;

  const lookup = makeNameLookup(project);
  // Arrows first: they decide which inputs a “Give back” has.
  for (const w of arrowsFirst(changes.addWires)) {
    if (w.toPin !== 'in') syncReturns({ nodes: [...nodes.values()], edges });
    if (addWire(edges, w, nodes, lookup)) rewired++;
    else skipped++;
  }
  syncReturns({ nodes: [...nodes.values()], edges });
  if (rewired && !added.length && !removed.length) done.push('Rewires some blocks');

  // New blocks go in a row of their own under everything; nothing else moves.
  if (added.length) {
    const ids = new Set(added.map((n) => n.id));
    const { places } = layOut(added, edges.filter((e) => ids.has(e.source) && ids.has(e.target)), lookup);
    const bottoms = [
      ...[...nodes.values()].filter((n) => !ids.has(n.id)).map((n) => n.position.y + layOut([n], [], lookup).heights.get(n.id)!),
      ...(project.graph.notes ?? []).map((n) => n.position.y + n.height),
    ];
    const top = bottoms.length ? Math.max(...bottoms) + 80 : 0;
    for (const n of added) n.position = { x: places[n.id].x, y: places[n.id].y + top };
  }

  project.graph = { ...project.graph, nodes: [...nodes.values()], edges };
  return { project: parseProject(project), done, skipped };
}
