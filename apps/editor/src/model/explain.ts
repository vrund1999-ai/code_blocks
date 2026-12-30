// The logic written out in plain English: one story for each thing that starts
// blocks running, with the steps in the order they run and the values they use.
// It is worked out here from the blocks themselves; nothing is sent anywhere.

import { blockResults } from '@code-blocks/engine/nodes/custom';
import { defaultConfig, getNodeDef, inputPins, outputPins } from '@code-blocks/engine/registry';
import type { NameLookup, NodeDef, Pin } from '@code-blocks/engine/types';
import { makeNameLookup } from './tree';
import type { GraphEdge, GraphNode, Project } from './types';
import { describeBlock } from './usage';

/** Where a story stops being written out, so a tangle of wires can't go on for ever. */
const MOST_LINES = 200;

export interface Line {
  /** The block the line is about, if it is about one. */
  nodeId?: string;
  /** How far the line is indented: the steps of an “if” or a loop are one further in. */
  depth: number;
  text: string;
}

export interface Story {
  id: string;
  /** What starts it, then what happens. */
  lines: Line[];
  /** Every block the story reads or runs. */
  blocks: Set<string>;
}

/** A block that only gives a value, in words. `v` is one of its inputs in words. */
const VALUES: Record<string, (c: Record<string, unknown>, v: (pin: string) => string, names: NameLookup) => string> = {
  'data.text': (c) => quoted(c.value),
  'data.number': (c) => String(c.value ?? 0),
  'data.boolean': (c) => yesNo(c.value),
  'data.getVariable': (c, _, n) => named(n.variable(c.variable)),
  'data.getInputValue': (c, _, n) => `what’s in ${named(n.element(c.element))}`,
  'data.join': (_, v) => `${v('a')} followed by ${v('b')}`,
  'data.math': (c, v) => {
    const op = String(c.op ?? '+');
    if (op === 'min' || op === 'max') return `the ${op === 'min' ? 'smaller' : 'bigger'} of ${v('a')} and ${v('b')}`;
    if (op === '%') return `the remainder of ${v('a')} divided by ${v('b')}`;
    const word: Record<string, string> = { '+': 'plus', '-': 'minus', '*': 'times', '/': 'divided by' };
    return `(${v('a')} ${word[op] ?? 'plus'} ${v('b')})`;
  },
  'data.compare': (c, v) => {
    const op = String(c.op ?? '=');
    if (op === 'empty') return `${v('a')} is empty`;
    const word: Record<string, string> = { '=': 'equals', '!=': 'is not', '>': 'is bigger than', '<': 'is smaller than' };
    return `${v('a')} ${word[op] ?? 'equals'} ${v('b')}`;
  },
  'data.logic': (c, v) => `(${v('a')} ${c.op === 'or' ? 'or' : 'and'} ${v('b')})`,
  'data.not': (_, v) => `the opposite of ${v('a')}`,
  'data.random': (_, v) => `a random number from ${v('min')} to ${v('max')}`,
  'data.listLength': (_, v) => `the number of items in ${v('list')}`,
  'data.listItem': (_, v) => `${itemAt(v('index'))} of ${v('list')}`,
};

/** A step, in words. Blocks without one here are told by their sentence and inputs. */
const STEPS: Record<string, (c: Record<string, unknown>, v: (pin: string) => string, names: NameLookup) => string> = {
  'action.setText': (c, v, n) => `Set the text of ${named(n.element(c.element))} to ${v('text')}`,
  'action.setInputValue': (c, v, n) => `Put ${v('value')} in ${named(n.element(c.element))}`,
  'action.setVisible': (c, v, n) => {
    const element = named(n.element(c.element));
    const visible = v('visible');
    if (visible === 'yes') return `Show ${element}`;
    if (visible === 'no') return `Hide ${element}`;
    return `Show ${element} if ${visible}, otherwise hide it`;
  },
  'action.setVariable': (c, v, n) => `Set ${named(n.variable(c.variable))} to ${v('value')}`,
  'action.changeVariable': (c, v, n) => `Add ${v('amount')} to ${named(n.variable(c.variable))}`,
  'action.addToList': (c, v, n) => `Add ${v('item')} to ${named(n.variable(c.variable))}`,
  'action.removeFromList': (c, v, n) => `Remove ${itemAt(v('index'))} from ${named(n.variable(c.variable))}`,
  'action.toast': (_, v) => `Show the message ${v('message')}`,
  'action.goToScreen': (c, _, n) => `Go to the screen ${named(n.screen(c.screen))}`,
  'action.wait': (_, v) => `Wait for this many seconds: ${v('seconds')}`,
  'action.saveStorage': (c, v) => `Save ${v('value')} on this device as ${named(c.key)}`,
  'action.loadStorage': (c) => `Load what was saved as ${named(c.key)}`,
  'flow.if': (_, v) => `If ${v('condition')}:`,
  'flow.repeat': (_, v) => `Do this ${v('times')} times:`,
  'flow.while': (_, v) => `Keep doing this while ${v('condition')}:`,
  'flow.forEach': (_, v) => `Do this for each item in ${v('list')}:`,
  'server.email': (_, v) => `Email me “${v('subject')}”, saying ${v('message')}`,
  'custom.return': (c, v) => `Give back ${[v('value'), ...blockResults(c).map((p) => v(`r_${p.id}`))].join(' and ')}, and stop`,
};

/**
 * What a value made by an earlier step is called, by block type and pin.
 * Custom blocks' inputs go by their own names.
 */
const EARLIER: Record<string, string> = {
  'event.inputChange.value': 'the new value',
  'event.listDelete.index': 'the deleted item’s position',
  'event.listDelete.item': 'the deleted item',
  'event.cardClick.index': 'the clicked item’s position',
  'event.cardClick.item': 'the clicked item',
  'event.click.index': 'the card’s position',
  'event.click.item': 'the card’s item',
  'event.hover.index': 'the card’s position',
  'event.hover.item': 'the card’s item',
  'event.keyPress.key': 'the key pressed',
  'action.loadStorage.value': 'what was loaded',
  'action.loadStorage.found': 'something was saved',
  'flow.repeat.count': 'the count',
  'flow.while.count': 'the count',
  'flow.forEach.item': 'the item',
  'flow.forEach.index': 'the item’s position',
  'action.fetch.result': 'what was fetched',
  'action.fetch.status': 'the status code',
  'action.fetch.error': 'the problem',
  'table.query.rows': 'the rows found',
  'table.query.count': 'how many rows were found',
  'table.query.first': 'the first row found',
  'table.add.row': 'the new row',
  'table.add.id': 'the new row’s id',
  'table.update.row': 'the changed row',
  'table.update.found': 'the row was found',
  'table.delete.found': 'the row was found',
  'server.http.body': 'the data sent',
  'server.http.query': 'the address values',
  'server.http.method': 'the method',
  'server.form.values': 'the form’s values',
  'server.schedule.time': 'the time',
  'server.sendForm.reply': 'the server’s reply',
};

/** “item 2 of …”, or “the item at … of …” when the position isn’t a plain number. */
const itemAt = (position: string) => (/^\d+$/.test(position) ? `item ${position}` : `the item at ${position}`);

const named = (name: unknown) => (name ? `“${String(name)}”` : '(nothing picked)');
const quoted = (value: unknown) => (value === undefined || value === '' ? 'nothing' : `“${String(value)}”`);
const yesNo = (value: unknown) => (value === true || value === 'true' ? 'yes' : 'no');

/** Blocks start a story when nothing can lead into them but they lead on. */
const starts = (def: NodeDef) => !def.inputs.some((p) => p.kind === 'exec') && def.outputs.some((p) => p.kind === 'exec');

export function explain(project: Project): Story[] {
  const names = makeNameLookup(project);
  const { nodes, edges } = project.graph;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const configOf = (node: GraphNode, def: NodeDef) => ({ ...defaultConfig(def), ...node.config });
  const inOrder = (from: string, pin: string) =>
    edges
      .filter((e) => e.kind === 'exec' && e.source === from && e.sourcePin === pin && byId.has(e.target))
      .map((e) => byId.get(e.target)!)
      // As the interpreter does it: top to bottom.
      .sort((a, b) => a.position.y - b.position.y);

  /** The value on a data input: what is wired into it, or what is typed there. */
  function value(node: GraphNode, pin: Pin, blocks: Set<string>, seen: Set<string>): string {
    const def = getNodeDef(node.type)!;
    const wire = edges.find((e) => e.kind === 'data' && e.target === node.id && e.targetPin === pin.id);
    if (wire && byId.has(wire.source)) return fromWire(wire, blocks, seen);
    const typed = configOf(node, def)[pin.id] ?? pin.inline?.default;
    if (!pin.inline || typed === undefined) return 'nothing';
    if (pin.inline.type === 'boolean') return yesNo(typed);
    if (pin.inline.type === 'number') return String(typed);
    return quoted(typed);
  }

  function fromWire(wire: GraphEdge, blocks: Set<string>, seen: Set<string>): string {
    const source = byId.get(wire.source)!;
    const def = getNodeDef(source.type);
    if (!def) return 'an unknown value';
    blocks.add(source.id);
    const config = configOf(source, def);
    // Something a step made earlier: the item of a loop, what an event carried.
    if (!def.evaluate) {
      const earlier = EARLIER[`${source.type}.${wire.sourcePin}`];
      if (earlier) return earlier;
      const label = outputPins(def, config, names).find((p) => p.id === wire.sourcePin)?.label;
      if (source.type === 'custom.define') return `the input ${named(label)}`;
      return label ? `the ${label.toLowerCase()}` : 'an earlier value';
    }
    if (seen.has(source.id)) return 'itself';
    const within = new Set(seen).add(source.id);
    const v = (id: string) => {
      const pin = inputPins(def, config).find((p) => p.id === id);
      return pin ? value(source, pin, blocks, within) : 'nothing';
    };
    const words = VALUES[source.type];
    if (words) return words(config, v, names);
    return `the result of ${described(source, def, blocks, within)}`;
  }

  /** A block by its sentence, followed by what goes into it. */
  function described(node: GraphNode, def: NodeDef, blocks: Set<string>, seen: Set<string>): string {
    const inputs = inputPins(def, configOf(node, def))
      .filter((p) => p.kind === 'data')
      .map((p) => `${p.label}: ${value(node, p, blocks, seen)}`);
    const sentence = describeBlock(node, names);
    return inputs.length ? `${sentence} (${inputs.join(', ')})` : sentence;
  }

  function step(node: GraphNode, depth: number, story: Story, path: Set<string>) {
    if (story.lines.length >= MOST_LINES) {
      if (story.lines.length === MOST_LINES) story.lines.push({ depth: 0, text: '…and more' });
      return;
    }
    const def = getNodeDef(node.type);
    if (!def) return;
    if (path.has(node.id)) {
      story.lines.push({ nodeId: node.id, depth, text: `…and round again to “${describeBlock(node, names)}”` });
      return;
    }
    story.blocks.add(node.id);
    const config = configOf(node, def);
    const v = (id: string) => {
      const pin = inputPins(def, config).find((p) => p.id === id);
      return pin ? value(node, pin, story.blocks, new Set()) : 'nothing';
    };
    const words = STEPS[node.type];
    const text = words ? words(config, v, names) : described(node, def, story.blocks, new Set());
    story.lines.push({ nodeId: node.id, depth, text: starts(def) ? `${text}:` : text });

    const within = new Set(path).add(node.id);
    const branches = outputPins(def, config, names).filter((p) => p.kind === 'exec');
    // A start's steps are indented under it. “Then” and “When done” carry on at
    // the same depth; the other ways out of a block are indented.
    const carriesOn = (p: Pin) => p.id === 'next' || p.id === 'done';
    for (const pin of branches.filter((p) => !carriesOn(p))) {
      const next = inOrder(node.id, pin.id);
      const isIf = node.type === 'flow.if';
      if (!next.length) {
        if (isIf && pin.id === 'then') story.lines.push({ depth: depth + 1, text: 'Do nothing' });
        continue;
      }
      if (isIf && pin.id === 'else') story.lines.push({ nodeId: node.id, depth, text: 'Otherwise:' });
      // Loops have said what their steps are for; other ways out need a heading.
      else if (!isIf && pin.id !== 'body') story.lines.push({ nodeId: node.id, depth, text: `${pin.label}:` });
      for (const n of next) step(n, depth + 1, story, within);
    }
    for (const pin of branches.filter(carriesOn)) {
      for (const n of inOrder(node.id, pin.id)) step(n, starts(def) ? depth + 1 : depth, story, within);
    }
  }

  const stories = nodes
    .filter((n) => {
      const def = getNodeDef(n.type);
      return def && starts(def);
    })
    .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
    .map((n) => {
      const story: Story = { id: n.id, lines: [], blocks: new Set() };
      step(n, 0, story, new Set());
      if (story.lines.length === 1) story.lines.push({ depth: 1, text: 'Nothing yet: no blocks are wired to it' });
      return story;
    });

  // Steps nothing leads to are worth saying, as they never run.
  const reached = new Set(stories.flatMap((s) => [...s.blocks]));
  const stray = nodes.filter((n) => !reached.has(n.id) && getNodeDef(n.type)?.inputs.some((p) => p.kind === 'exec'));
  if (stray.length) {
    const story: Story = { id: 'stray', lines: [{ depth: 0, text: 'Not connected to a start, so these never run:' }], blocks: new Set() };
    for (const n of stray) if (!story.blocks.has(n.id)) step(n, 1, story, new Set());
    stories.push(story);
  }
  return stories;
}
