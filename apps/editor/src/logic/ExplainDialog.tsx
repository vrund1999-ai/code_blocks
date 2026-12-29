// "Explain": the app's logic in plain English. Picking a line goes to its block.

import { useEffect, useMemo, useRef, useState } from 'react';
import { explain } from '../model/explain';
import { useProjectStore } from '../model/projectStore';
import { focusBlock } from './focus';

interface Props {
  /** The blocks selected when it was opened; only the stories with one of them show at first. */
  selected: string[];
  onClose(): void;
}

export function ExplainDialog({ selected, onClose }: Props) {
  const project = useProjectStore((s) => s.project);
  const [everything, setEverything] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const stories = useMemo(() => explain(project), [project]);
  const chosen = stories.filter((s) => selected.some((id) => s.blocks.has(id)));
  const narrowed = !everything && chosen.length > 0 && chosen.length < stories.length;
  const shown = narrowed ? chosen : stories;

  const goTo = (id: string) => {
    useProjectStore.getState().select({ kind: 'node', id });
    focusBlock(id);
    onClose();
  };

  return (
    <dialog ref={dialog} className="describe-app explain" aria-labelledby="explain-title" onClose={onClose}>
      <h2 id="explain-title">📖 What your app does</h2>
      {stories.length === 0 && <p>There are no blocks to explain yet.</p>}
      {narrowed && (
        <p className="hint">
          Showing the parts with the selected block.{' '}
          <button type="button" className="link-btn" onClick={() => setEverything(true)}>
            Show everything
          </button>
        </p>
      )}
      {shown.map((story) => (
        <ul key={story.id} className="explain-story">
          {story.lines.map((line, i) => (
            <li key={i} style={{ paddingLeft: line.depth * 18 }}>
              {line.nodeId ? (
                <button type="button" onClick={() => goTo(line.nodeId!)}>
                  {line.text}
                </button>
              ) : (
                <span>{line.text}</span>
              )}
            </li>
          ))}
        </ul>
      ))}
      <button type="button" className="btn" onClick={onClose}>
        Close
      </button>
    </dialog>
  );
}
