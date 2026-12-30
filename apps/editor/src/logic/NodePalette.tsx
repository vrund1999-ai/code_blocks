import { useReactFlow } from '@xyflow/react';
import { useState } from 'react';
import { blockName, callConfig, callType } from '@code-blocks/engine/nodes/custom';
import { CATEGORIES, nodesInCategory } from '@code-blocks/engine/registry';
import { useProjectStore } from '../model/projectStore';
import { NODE_DRAG_MIME } from './LogicCanvas';

export function NodePalette() {
  const rf = useReactFlow();
  const addNode = useProjectStore((s) => s.addNode);
  const nodes = useProjectStore((s) => s.project.graph.nodes);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const addAtCenter = (type: string, config?: Record<string, unknown>) => {
    const rect = document.querySelector('.logic-canvas')?.getBoundingClientRect();
    if (!rect) return;
    const pos = rf.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    const jitter = () => Math.round((Math.random() - 0.5) * 60);
    addNode(type, { x: pos.x - 110 + jitter(), y: pos.y - 60 + jitter() }, config);
  };

  return (
    <div className="panel-section node-palette">
      <h2 className="panel-title">Blocks</h2>
      <input className="field-input search" placeholder="Search blocks…" value={query} onChange={(e) => setQuery(e.target.value)} />
      {CATEGORIES.map((cat) => {
        const defs = nodesInCategory(cat.id).filter(
          (d) => !q || d.label.toLowerCase().includes(q) || d.description.toLowerCase().includes(q),
        );
        // The user's own blocks, one for each definition on the graph.
        const own =
          cat.id === 'custom'
            ? nodes.filter((n) => n.type === 'custom.define' && (!q || blockName(n.config).toLowerCase().includes(q)))
            : [];
        if (!defs.length && !own.length) return null;
        return (
          <div key={cat.id} className="node-cat">
            <div className="node-cat-title" style={{ ['--cat' as string]: cat.color }}>
              {cat.label} <span className="hint">{cat.hint}</span>
            </div>
            {defs.map((d) => (
              <button
                key={d.type}
                className="node-item"
                data-type={d.type}
                style={{ ['--cat' as string]: cat.color }}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(NODE_DRAG_MIME, d.type);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => addAtCenter(d.type)}
                title={`${d.description}\nDrag onto the canvas, or click to add.`}
              >
                {d.label}
              </button>
            ))}
            {own.map((n) => (
              <button
                key={n.id}
                className="node-item own-block"
                style={{ ['--cat' as string]: cat.color }}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(NODE_DRAG_MIME, `custom.call:${n.id}`);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onClick={() => addAtCenter(callType(n.config), callConfig(n.id, n.config))}
                title={`Use your block “${blockName(n.config)}”.\nDrag onto the canvas, or click to add.`}
              >
                {blockName(n.config)}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}
