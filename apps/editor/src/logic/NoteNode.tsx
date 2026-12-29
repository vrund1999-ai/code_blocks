// A comment on the logic graph: a sticky note, or a titled frame around a
// group of blocks.

import { NOTE_COLORS } from '@code-blocks/engine/graph';
import { NodeResizer, NodeToolbar, type NodeProps } from '@xyflow/react';
import { useEffect, useRef } from 'react';
import { useProjectStore } from '../model/projectStore';

/** A comment just added, whose text field takes the cursor once shown. */
export const newComment = { id: '' };

/** How much the size buttons change. */
const STEP = 20;

export function NoteNode({ id, selected }: NodeProps) {
  const note = useProjectStore((s) => s.project.graph.notes?.find((n) => n.id === id));
  const updateNote = useProjectStore((s) => s.updateNote);
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    if (newComment.id !== id) return;
    newComment.id = '';
    field.current?.focus();
  }, [id]);
  if (!note) return null;
  const frame = note.kind === 'frame';
  const min = frame ? { width: 160, height: 100 } : { width: 120, height: 70 };
  const color = note.color ?? (frame ? 'grey' : 'yellow');
  const resize = (by: { width?: number; height?: number }) => {
    // The size as it is now: a second press can come before this is redrawn.
    const now = useProjectStore.getState().project.graph.notes?.find((n) => n.id === id) ?? note;
    updateNote(id, {
      width: Math.max(min.width, now.width + (by.width ?? 0)),
      height: Math.max(min.height, now.height + (by.height ?? 0)),
    });
  };
  return (
    <div className={`graph-${note.kind} note-${color}${selected ? ' selected' : ''}`}>
      {/* Colours and sizes, for those without a pointer too. */}
      <NodeToolbar isVisible={selected} className="note-tools">
        <div role="group" aria-label="Colour">
          {NOTE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={`swatch note-${c}`}
              aria-label={c[0].toUpperCase() + c.slice(1)}
              aria-pressed={c === color}
              title={c}
              onClick={() => updateNote(id, { color: c })}
            />
          ))}
        </div>
        <div role="group" aria-label="Size">
          {(
            [
              ['Narrower', '↔ −', { width: -STEP }],
              ['Wider', '↔ +', { width: STEP }],
              ['Shorter', '↕ −', { height: -STEP }],
              ['Taller', '↕ +', { height: STEP }],
            ] as const
          ).map(([name, icon, by]) => (
            <button key={name} type="button" className="btn" aria-label={name} title={name} onClick={() => resize(by)}>
              {icon}
            </button>
          ))}
        </div>
      </NodeToolbar>
      <NodeResizer
        isVisible={selected}
        minWidth={min.width}
        minHeight={min.height}
        onResizeEnd={(_, box) => updateNote(id, { position: { x: box.x, y: box.y }, width: box.width, height: box.height })}
      />
      {/* Dragged by this strip; typing fields don't drag. */}
      <div className="note-header">
        {frame ? (
          <input
            ref={field}
            className="nodrag"
            aria-label="Group title"
            placeholder="Name this group"
            value={note.text}
            onChange={(e) => updateNote(id, { text: e.target.value })}
          />
        ) : (
          <span aria-hidden="true">💬</span>
        )}
      </div>
      {!frame && (
        <textarea
          ref={field}
          className="nodrag nowheel"
          aria-label="Comment text"
          placeholder="Write a comment"
          value={note.text}
          onChange={(e) => updateNote(id, { text: e.target.value })}
        />
      )}
    </div>
  );
}
