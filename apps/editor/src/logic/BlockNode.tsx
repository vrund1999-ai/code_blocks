import type { GraphEdge, GraphNode, LogicGraph } from '@code-blocks/engine/graph';
import { outsideReads } from '@code-blocks/engine/outsideReads';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { memo, useMemo } from 'react';
import { CATEGORIES, getNodeDef, inputPins, outputPins } from '@code-blocks/engine/registry';
import type { NameLookup, Pin } from '@code-blocks/engine/types';
import { useProjectStore } from '../model/projectStore';
import { useNamedParts } from '../model/useNamedParts';
import { makeNameLookup } from '../model/tree';
import { useDebugStore } from '../runtime/debugStore';
import { useRuntimeStore } from '../runtime/runtimeStore';
import { ConfigFieldInput, InlineValueInput } from '../app/fields';
import { BlockProblem } from './BlockProblem';

/** Looks built once for each version of a list, however many blocks ask. */
function cached<K extends object, V>(build: (of: K) => V) {
  const made = new WeakMap<K, V>();
  return (of: K) => {
    let value = made.get(of);
    if (value === undefined) made.set(of, (value = build(of)));
    return value;
  };
}
const readsOutside = cached((graph: LogicGraph) => outsideReads(graph));
const nodesById = cached((nodes: GraphNode[]) => new Map(nodes.map((n) => [n.id, n])));
const wiredPins = cached((edges: GraphEdge[]) => {
  const pins = new Map<string, string>();
  for (const e of edges) pins.set(e.target, `${pins.get(e.target) ?? ''} ${e.targetPin}`);
  return pins;
});

export const TYPE_COLORS: Record<string, string> = {
  text: '#e64980',
  number: '#15aabf',
  boolean: '#fa5252',
  list: '#fab005',
  record: '#7950f2',
  any: '#868e96',
};

export function useNameLookup(): NameLookup {
  const project = useNamedParts();
  return useMemo(() => makeNameLookup(project), [project]);
}

function PinHandle({ pin, side }: { pin: Pin; side: 'in' | 'out' }) {
  const isExec = pin.kind === 'exec';
  const color = isExec ? undefined : TYPE_COLORS[pin.valueType ?? 'any'];
  return (
    <Handle
      id={pin.id}
      type={side === 'in' ? 'target' : 'source'}
      position={side === 'in' ? Position.Left : Position.Right}
      className={isExec ? 'pin pin-exec' : 'pin pin-data'}
      style={color ? { background: color, borderColor: color } : undefined}
      title={isExec ? (side === 'in' ? 'Comes from' : 'Then') : `${pin.label} (${pin.valueType ?? 'any'})`}
    />
  );
}

function BlockNodeInner({ id, selected }: NodeProps) {
  const node = useProjectStore((s) => nodesById(s.project.graph.nodes).get(id));
  // The wired input pins, as one string so it only changes when they do.
  const wired = useProjectStore((s) => wiredPins(s.project.graph.edges).get(id) ?? '');
  const updateNodeConfig = useProjectStore((s) => s.updateNodeConfig);
  const flashing = useRuntimeStore((s) => Boolean(s.flashing[id]));
  const error = useRuntimeStore((s) => (s.error?.nodeId === id ? s.error.message : null));
  const breakpoint = useDebugStore((s) => Boolean(s.breakpoints[id]));
  const paused = useDebugStore((s) => s.held[0]?.nodeId === id);
  const names = useNameLookup();

  const connectedIn = useMemo(() => new Set(wired.split(' ')), [wired]);

  const outside = useProjectStore((s) => readsOutside(s.project.graph).get(id) ?? null);
  if (!node) return null;
  const def = getNodeDef(node.type);
  if (!def) return <div className="block unknown">Unknown block: {node.type}</div>;
  const cat = CATEGORIES.find((c) => c.id === def.category)!;
  const config = { ...Object.fromEntries(def.configFields.map((f) => [f.key, f.default])), ...node.config };
  const problem = def.validate?.(config) ?? outside;

  const inputs = inputPins(def, config);
  const execIns = inputs.filter((p) => p.kind === 'exec');
  const outputs = outputPins(def, config, names);
  const execOuts = outputs.filter((p) => p.kind === 'exec');
  const dataIns = inputs.filter((p) => p.kind === 'data');
  const dataOuts = outputs.filter((p) => p.kind === 'data');
  // Config fields that are shown in the sentence/fields area (pin defaults are inline).
  const fields = def.configFields;

  return (
    <div
      className={[
        'block',
        `cat-${def.category}`,
        selected && 'selected',
        flashing && 'flash',
        error && 'has-error',
        paused && 'paused',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ ['--cat' as string]: cat.color }}
      data-node-type={node.type}
    >
      <div className="block-header">
        {execIns.map((p) => (
          <PinHandle key={p.id} pin={p} side="in" />
        ))}
        {breakpoint && <span className="breakpoint" role="img" aria-label="Pause point" title="The app pauses before this block" />}
        <span className="block-title">{def.title?.(config) ?? def.label}</span>
        {execOuts.length === 1 && execOuts[0].id === 'next' && <PinHandle pin={execOuts[0]} side="out" />}
      </div>
      {def.sentence && <div className="block-sentence">{def.sentence(config, names)}</div>}

      {fields.length > 0 && (
        <div className="block-fields">
          {fields.map((f) => {
            const input = (
              <ConfigFieldInput
                compact
                field={f}
                value={config[f.key]}
                onChange={(v) => updateNodeConfig(id, { [f.key]: v })}
              />
            );
            // A field list has several controls, so it is a labelled group, not a <label>.
            return f.type === 'fields' || f.type === 'params' ? (
              <div key={f.key} className="block-field" role="group" aria-label={f.label}>
                <span>{f.label}</span>
                {input}
              </div>
            ) : (
              <label key={f.key} className="block-field">
                <span>{f.label}</span>
                {input}
              </label>
            );
          })}
        </div>
      )}

      {/* Named exec outputs (If / Repeat / For each) */}
      {!(execOuts.length === 1 && execOuts[0].id === 'next') &&
        execOuts.map((p) => (
          <div key={p.id} className="pin-row out exec">
            <span className="pin-label">{p.label} ▸</span>
            <PinHandle pin={p} side="out" />
          </div>
        ))}

      {dataIns.map((p) => (
        <div key={p.id} className="pin-row in">
          <PinHandle pin={p} side="in" />
          <span className="pin-label">{p.label}</span>
          {p.inline && !connectedIn.has(p.id) && (
            <InlineValueInput
              type={p.inline.type}
              label={p.label}
              placeholder={p.inline.placeholder}
              value={config[p.id] ?? p.inline.default}
              onChange={(v) => updateNodeConfig(id, { [p.id]: v })}
            />
          )}
        </div>
      ))}

      {dataOuts.map((p) => (
        <div key={p.id} className="pin-row out">
          <span className="pin-label">{p.label}</span>
          <PinHandle pin={p} side="out" />
        </div>
      ))}

      {(error || problem) && <BlockProblem nodeId={id} message={(error ?? problem)!} />}
    </div>
  );
}

export const BlockNode = memo(BlockNodeInner);
