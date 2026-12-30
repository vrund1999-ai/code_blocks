// The user's own blocks. A *Define block* starts one: the steps wired below it
// are what it does, and its inputs are value pins those steps can read. A
// *custom.call* block runs it, and *Give back* ends it with a result.
//
// A block can give back several values: the first ("Gives back") and any more,
// each with a name of its own.
//
// A call keeps a copy of the block's name, inputs and results, and a *Give back*
// below a definition a copy of the extra results, so their pins are known
// without looking anything up. `syncCalls` keeps the copies right.

import { coerceTo } from '../convert';
import type { LogicGraph, ValueType } from '../graph';
import { execIn, execOut, type BlockGave, type NodeDef, type Pin } from '../types';

export interface BlockParam {
  id: string;
  name: string;
  type: Exclude<ValueType, 'any'>;
}

export const PARAM_TYPES: { value: BlockParam['type']; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'boolean', label: 'Yes or no' },
  { value: 'list', label: 'List' },
  { value: 'record', label: 'Record' },
];

const isType = (t: unknown): t is BlockParam['type'] => PARAM_TYPES.some((x) => x.value === t);

/** The inputs set up on a block, ignoring anything malformed. */
export function blockParams(config: Record<string, unknown>): BlockParam[] {
  return paramList(config.inputs);
}

/** The values a block gives back besides the first. */
export const blockResults = (config: Record<string, unknown>) => paramList(config.results);

function paramList(raw: unknown): BlockParam[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (p): p is BlockParam => typeof p === 'object' && p !== null && typeof p.id === 'string' && typeof p.name === 'string' && isType(p.type),
  );
}

/** The type of what the block gives back, or undefined when it gives nothing. */
export const resultType = (config: Record<string, unknown>) => (isType(config.result) ? config.result : undefined);

/** Whether a definition makes a value block: no white arrows, worked out when its result is needed. */
export const isValueBlock = (define: Record<string, unknown>) => define.use === 'value';

/** The block type that runs a definition. */
export const callType = (define: Record<string, unknown>) => (isValueBlock(define) ? 'custom.value' : 'custom.call');

/** Whether a block runs one of the user's own blocks. */
export const isCall = (type: string) => type === 'custom.call' || type === 'custom.value';

export const blockName = (config: Record<string, unknown>) =>
  (typeof config.name === 'string' && config.name.trim()) || 'My block';

/** The pin of one input, on the definition and on its calls. It survives renaming. */
export const paramPinId = (paramId: string) => `p_${paramId}`;
/** The pin of one of the extra results, on *Give back* and on the calls. */
export const resultPinId = (resultId: string) => `r_${resultId}`;

const resultName = (config: Record<string, unknown>) => (typeof config.resultName === 'string' ? config.resultName : '');

/** The output pins of a call: the first result, then the named ones. */
function resultPins(config: Record<string, unknown>): Pin[] {
  const type = resultType(config);
  return [
    ...(type ? [{ id: 'result', label: resultName(config).trim() || 'Result', kind: 'data' as const, valueType: type }] : []),
    ...blockResults(config).map((p) => ({ id: resultPinId(p.id), label: p.name.trim() || '(no name)', kind: 'data' as const, valueType: p.type })),
  ];
}

const INLINE: Partial<Record<BlockParam['type'], NonNullable<Pin['inline']>>> = {
  text: { type: 'text', default: '' },
  number: { type: 'number', default: 0 },
  boolean: { type: 'boolean', default: false },
};

const paramPins = (config: Record<string, unknown>, inline: boolean): Pin[] =>
  blockParams(config).map((p) => ({
    id: paramPinId(p.id),
    label: p.name.trim() || '(no name)',
    kind: 'data',
    valueType: p.type,
    ...(inline && INLINE[p.type] ? { inline: INLINE[p.type] } : {}),
  }));

/** The settings of a new call of the block defined by `id`. */
export function callConfig(id: string, define: Record<string, unknown>): Record<string, unknown> {
  return {
    block: id,
    name: blockName(define),
    inputs: blockParams(define).map((p) => ({ ...p })),
    result: resultType(define) ?? 'none',
    resultName: resultName(define),
    results: blockResults(define).map((p) => ({ ...p })),
  };
}

/**
 * Gives every *Give back* below a definition that block's extra results, so it
 * has an input for each. One that no definition leads to keeps what it had, so
 * unwiring an arrow for a moment loses nothing. Changes `graph` in place.
 */
export function syncReturns(graph: LogicGraph): void {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const arrows = new Map<string, string[]>();
  for (const e of graph.edges) if (e.kind === 'exec') arrows.set(e.source, [...(arrows.get(e.source) ?? []), e.target]);
  for (const define of graph.nodes) {
    if (define.type !== 'custom.define') continue;
    const inside = new Set([define.id]);
    for (const id of inside) for (const next of arrows.get(id) ?? []) inside.add(next);
    const results = blockResults(define.config);
    for (const id of inside) {
      const node = byId.get(id);
      if (node?.type !== 'custom.return' || JSON.stringify(blockResults(node.config)) === JSON.stringify(results)) continue;
      const stays = new Map(results.map((p) => [p.id, p.type]));
      for (const old of blockResults(node.config)) if (stays.get(old.id) !== old.type) delete node.config[resultPinId(old.id)];
      node.config.results = results.map((p) => ({ ...p }));
    }
  }
}

/**
 * Brings every call up to date with its definition: name, inputs and result,
 * dropping typed-in values and wires of pins that are gone. A call whose
 * definition was deleted loses its link to it. Changes `graph` in place.
 */
export function syncCalls(graph: LogicGraph): void {
  syncReturns(graph);
  const defines = new Map(graph.nodes.filter((n) => n.type === 'custom.define').map((n) => [n.id, n]));
  const pins = new Map<string, Set<string>>();
  for (const [id, d] of defines) pins.set(id, new Set(blockParams(d.config).map((p) => paramPinId(p.id))));
  for (const call of graph.nodes) {
    if (!isCall(call.type) || call.config.block === undefined) continue;
    const define = defines.get(String(call.config.block));
    if (!define) {
      delete call.config.block;
      continue;
    }
    // “Used as” changed: the calls turn into the other kind of block.
    if (call.type !== callType(define.config)) call.type = callType(define.config);
    const next = callConfig(define.id, define.config);
    const before = blockParams(call.config);
    for (const old of before) {
      const now = blockParams(next).find((p) => p.id === old.id);
      if (!now || now.type !== old.type) delete call.config[paramPinId(old.id)];
    }
    const kept = new Map(blockResults(next).map((p) => [p.id, p.type]));
    for (const old of blockResults(call.config)) if (kept.get(old.id) !== old.type) delete call.config[resultPinId(old.id)];
    if (JSON.stringify(callConfig(define.id, call.config)) !== JSON.stringify(next)) Object.assign(call.config, next);
    pins.set(call.id, pins.get(define.id)!);
  }
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const gone = (nodeId: string, pin: string) => {
    // A value block has no white arrows.
    if ((pin === 'in' || pin === 'next') && byId.get(nodeId)?.type === 'custom.value') return true;
    if (pin.startsWith('p_')) return pins.has(nodeId) && !pins.get(nodeId)!.has(pin);
    const node = byId.get(nodeId);
    if (pin.startsWith('r_') && node && (node.type === 'custom.return' || (isCall(node.type) && node.config.block !== undefined))) {
      return !blockResults(node.config).some((p) => resultPinId(p.id) === pin);
    }
    return pin === 'result' && !!node && isCall(node.type) && node.config.block !== undefined && !resultType(node.config);
  };
  const edges = graph.edges.filter((e) => !gone(e.source, e.sourcePin) && !gone(e.target, e.targetPin));
  if (edges.length !== graph.edges.length) graph.edges = edges;
}

/** What a call's output pins carry, from what the block gave back. */
function results(config: Record<string, unknown>, given: BlockGave): Record<string, unknown> {
  const type = resultType(config);
  return Object.fromEntries([
    ...(type ? [['result', coerceTo(type, given.value ?? '')]] : []),
    ...blockResults(config).map((p) => [resultPinId(p.id), coerceTo(p.type, given.more[resultPinId(p.id)] ?? '')]),
  ]);
}

export const customNodes: NodeDef[] = [
  {
    type: 'custom.define',
    category: 'custom',
    label: 'Define block',
    description: 'Makes a block of your own. Wire its steps below it; it then appears under My blocks.',
    inputs: [],
    outputs: [execOut],
    dynamicOutputs: (config) => paramPins(config, false),
    configFields: [
      { key: 'name', label: 'Name', type: 'text', default: 'My block' },
      { key: 'inputs', label: 'Inputs', type: 'params', default: [] },
      {
        key: 'use',
        label: 'Used as',
        type: 'select',
        default: 'step',
        options: [
          { value: 'step', label: 'A step' },
          { value: 'value', label: 'A value' },
        ],
      },
      { key: 'result', label: 'Gives back', type: 'select', default: 'none', options: [{ value: 'none', label: 'Nothing' }, ...PARAM_TYPES] },
      { key: 'resultName', label: 'Result name', type: 'text', default: '' },
      { key: 'results', label: 'Also gives back', type: 'params', noun: 'result', default: [] },
    ],
    sentence: (c) => `Define “${blockName(c)}”`,
    validate: (c) => {
      if (typeof c.name === 'string' && !c.name.trim()) return 'Give this block a name.';
      if (isValueBlock(c) && !resultType(c) && !blockResults(c).length) return `“${blockName(c)}” is used as a value, so pick what it gives back.`;
      const seen = new Set<string>();
      for (const p of blockParams(c)) {
        const name = p.name.trim().toLowerCase();
        if (!name) return `One of the inputs of “${blockName(c)}” has no name.`;
        if (seen.has(name)) return `Two inputs of “${blockName(c)}” are called “${p.name.trim()}”.`;
        seen.add(name);
      }
      const given = new Set(resultType(c) ? [(resultName(c).trim() || 'Result').toLowerCase()] : []);
      for (const p of blockResults(c)) {
        const name = p.name.trim().toLowerCase();
        if (!name) return `One of the results of “${blockName(c)}” has no name.`;
        if (given.has(name)) return `Two results of “${blockName(c)}” are called “${p.name.trim()}”.`;
        given.add(name);
      }
      return null;
    },
  },
  {
    type: 'custom.return',
    category: 'custom',
    label: 'Give back',
    description: 'Ends your block and gives back a value to whatever used it.',
    inputs: [execIn, { id: 'value', label: 'Value', kind: 'data', valueType: 'any', inline: { type: 'text', default: '' } }],
    outputs: [],
    // An input for each of the block's extra results, after the first.
    dynamicInputs: (config) =>
      blockResults(config).map((p) => ({
        id: resultPinId(p.id),
        label: p.name.trim() || '(no name)',
        kind: 'data',
        valueType: p.type,
        ...(INLINE[p.type] ? { inline: INLINE[p.type] } : {}),
      })),
    configFields: [],
    sentence: () => 'Give back a value and stop',
    async execute(ctx) {
      const value = await ctx.input('value');
      const more: Record<string, unknown> = {};
      for (const p of blockResults(ctx.config)) more[resultPinId(p.id)] = coerceTo(p.type, await ctx.input(resultPinId(p.id)));
      ctx.giveBack(value, more);
      return null;
    },
  },
  {
    type: 'custom.call',
    category: 'custom',
    // One palette entry per definition, made by the editor, so not listed itself.
    hidden: true,
    label: 'My block',
    title: blockName,
    description: 'Runs one of your own blocks.',
    inputs: [execIn],
    dynamicInputs: (config) => paramPins(config, true),
    outputs: [execOut],
    dynamicOutputs: resultPins,
    configFields: [],
    sentence: (c) => `Do “${blockName(c)}”`,
    validate: (c) => (c.block ? null : `“${blockName(c)}” isn’t defined any more. Delete this block, or bring its definition back.`),
    async execute(ctx) {
      const args: Record<string, unknown> = {};
      for (const p of blockParams(ctx.config)) args[paramPinId(p.id)] = coerceTo(p.type, await ctx.input(paramPinId(p.id)));
      const given = await ctx.callBlock(String(ctx.config.block), args);
      ctx.setOutputs(results(ctx.config, given));
    },
  },
  {
    type: 'custom.value',
    category: 'custom',
    hidden: true,
    label: 'My value',
    title: blockName,
    description: 'Works out a value with one of your own blocks.',
    inputs: [],
    dynamicInputs: (config) => paramPins(config, true),
    outputs: [],
    dynamicOutputs: resultPins,
    configFields: [],
    sentence: (c) => `“${blockName(c)}”`,
    validate: (c) => (c.block ? null : `“${blockName(c)}” isn’t defined any more. Delete this block, or bring its definition back.`),
    async evaluate(ctx) {
      const args: Record<string, unknown> = {};
      for (const p of blockParams(ctx.config)) args[paramPinId(p.id)] = coerceTo(p.type, await ctx.input(paramPinId(p.id)));
      return results(ctx.config, await ctx.callBlock(String(ctx.config.block), args));
    },
  },
];
