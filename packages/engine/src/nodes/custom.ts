// The user's own blocks. A *Define block* starts one: the steps wired below it
// are what it does, and its inputs are value pins those steps can read. A
// *custom.call* block runs it, and *Give back* ends it with a result.
//
// A call keeps a copy of the block's name, inputs and result type, so its pins
// are known without looking anything up. `syncCalls` keeps the copies right.

import { coerceTo } from '../convert';
import type { LogicGraph, ValueType } from '../graph';
import { execIn, execOut, type NodeDef, type Pin } from '../types';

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
  const raw = config.inputs;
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
  };
}

/**
 * Brings every call up to date with its definition: name, inputs and result,
 * dropping typed-in values and wires of pins that are gone. A call whose
 * definition was deleted loses its link to it. Changes `graph` in place.
 */
export function syncCalls(graph: LogicGraph): void {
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
    if (JSON.stringify(callConfig(define.id, call.config)) !== JSON.stringify(next)) Object.assign(call.config, next);
    pins.set(call.id, pins.get(define.id)!);
  }
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const gone = (nodeId: string, pin: string) => {
    // A value block has no white arrows.
    if ((pin === 'in' || pin === 'next') && byId.get(nodeId)?.type === 'custom.value') return true;
    if (pin.startsWith('p_')) return pins.has(nodeId) && !pins.get(nodeId)!.has(pin);
    const node = byId.get(nodeId);
    return pin === 'result' && !!node && isCall(node.type) && node.config.block !== undefined && !resultType(node.config);
  };
  const edges = graph.edges.filter((e) => !gone(e.source, e.sourcePin) && !gone(e.target, e.targetPin));
  if (edges.length !== graph.edges.length) graph.edges = edges;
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
    ],
    sentence: (c) => `Define “${blockName(c)}”`,
    validate: (c) => {
      if (typeof c.name === 'string' && !c.name.trim()) return 'Give this block a name.';
      if (isValueBlock(c) && !resultType(c)) return `“${blockName(c)}” is used as a value, so pick what it gives back.`;
      const seen = new Set<string>();
      for (const p of blockParams(c)) {
        const name = p.name.trim().toLowerCase();
        if (!name) return `One of the inputs of “${blockName(c)}” has no name.`;
        if (seen.has(name)) return `Two inputs of “${blockName(c)}” are called “${p.name.trim()}”.`;
        seen.add(name);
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
    configFields: [],
    sentence: () => 'Give back a value and stop',
    async execute(ctx) {
      ctx.giveBack(await ctx.input('value'));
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
    dynamicOutputs: (config) => {
      const type = resultType(config);
      return type ? [{ id: 'result', label: 'Result', kind: 'data', valueType: type }] : [];
    },
    configFields: [],
    sentence: (c) => `Do “${blockName(c)}”`,
    validate: (c) => (c.block ? null : `“${blockName(c)}” isn’t defined any more. Delete this block, or bring its definition back.`),
    async execute(ctx) {
      const args: Record<string, unknown> = {};
      for (const p of blockParams(ctx.config)) args[paramPinId(p.id)] = coerceTo(p.type, await ctx.input(paramPinId(p.id)));
      const given = await ctx.callBlock(String(ctx.config.block), args);
      const type = resultType(ctx.config);
      if (type) ctx.setOutputs({ result: coerceTo(type, given ?? '') });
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
    dynamicOutputs: (config) => {
      const type = resultType(config);
      return type ? [{ id: 'result', label: 'Result', kind: 'data', valueType: type }] : [];
    },
    configFields: [],
    sentence: (c) => `“${blockName(c)}”`,
    validate: (c) => (c.block ? null : `“${blockName(c)}” isn’t defined any more. Delete this block, or bring its definition back.`),
    async evaluate(ctx) {
      const args: Record<string, unknown> = {};
      for (const p of blockParams(ctx.config)) args[paramPinId(p.id)] = coerceTo(p.type, await ctx.input(paramPinId(p.id)));
      const given = await ctx.callBlock(String(ctx.config.block), args);
      return { result: coerceTo(resultType(ctx.config) ?? 'text', given ?? '') };
    },
  },
];
