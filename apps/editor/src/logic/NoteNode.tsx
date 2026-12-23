// A comment on the logic graph: a sticky note, or a titled frame around a
// group of blocks.

import { NodeResizer, type NodeProps } from '@xyflow/react';
import { useEffect, useRef } from 'react';
import { useProjectStore } from '../model/projectStore';

/** A comment just added, whose text field takes the cursor once shown. */
export const newComment = { id: '' };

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
  return (
    <div className={`graph-${note.kind}${selected ? ' selected' : ''}`}>
      <NodeResizer
        isVisible={selected}
        minWidth={frame ? 160 : 120}
        minHeight={frame ? 100 : 70}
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
