// Shown over the graph while the app is paused (RT-3): which block is next, the
// variables as they are now, and the buttons to go on.

import { getNodeDef } from '@code-blocks/engine/registry';
import { previewValue } from '@code-blocks/engine/preview';
import { useProjectStore } from '../model/projectStore';
import { resume, step, useDebugStore } from '../runtime/debugStore';
import { useRuntimeStore } from '../runtime/runtimeStore';
import { focusBlock } from './focus';

export function DebugBar() {
  const held = useDebugStore((s) => s.held);
  const node = useProjectStore((s) => s.project.graph.nodes.find((n) => n.id === held[0]?.nodeId));
  const variables = useProjectStore((s) => s.project.variables);
  const vars = useRuntimeStore((s) => s.vars);
  if (!held.length) return null;
  const def = node && getNodeDef(node.type);
  const name = node ? (def?.title?.(node.config) ?? def?.label ?? node.type) : 'a block';

  return (
    <div className="debug-bar" role="region" aria-label="Debugger">
      <p role="status">
        ⏸ Paused before{' '}
        <button className="link-btn" onClick={() => focusBlock(held[0].nodeId)}>
          {name}
        </button>
        {held.length > 1 && <span className="hint"> · {held.length - 1} more waiting</span>}
      </p>
      <button className="btn" onClick={step}>
        ⤵ Step
      </button>
      <button className="btn run" onClick={resume}>
        ▶ Continue
      </button>
      {variables.length > 0 && (
        <dl aria-label="Variables now">
          {variables.map((v) => {
            const value = previewValue(vars[v.id]);
            return (
              <div key={v.id}>
                <dt>{v.name}</dt>
                <dd title={value.full}>{value.short}</dd>
              </div>
            );
          })}
        </dl>
      )}
    </div>
  );
}
