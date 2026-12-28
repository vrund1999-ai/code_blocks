// The "Version history" dialog: the copies of the open project kept on the
// account (apps/server/src/projects.ts). Any of them can be brought back, and
// the person can keep one under a name of their own.

import { parseProject } from '@code-blocks/engine/project';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuthStore } from '../data/authStore';
import { keepVersion, listVersions, openVersion, type VersionMeta } from '../data/projectsApi';
import { useProjectStore } from '../model/projectStore';
import { stopApp } from '../runtime/controller';
import { pushToast } from '../runtime/runtimeStore';

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

export function VersionHistory({ onClose }: { onClose(): void }) {
  const signedIn = useAuthStore((s) => s.status === 'signed-in');
  const projectId = useProjectStore((s) => s.project.id);
  const [versions, setVersions] = useState<VersionMeta[] | null>(null);
  const [problem, setProblem] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => dialog.current?.showModal(), []);

  useEffect(() => {
    if (!signedIn) return;
    listVersions(projectId).then(setVersions, (err: Error) => setProblem(err.message));
  }, [signedIn, projectId]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem('');
    try {
      await work();
    } catch (err) {
      setProblem((err as Error).message);
    }
    setBusy(false);
  };

  const keep = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await keepVersion(useProjectStore.getState().project, label.trim());
      setLabel('');
      setVersions(await listVersions(projectId));
    });
  };

  const restore = (v: VersionMeta) =>
    run(async () => {
      const old = parseProject(await openVersion(projectId, v.id));
      // Closed while waiting, or another project opened: leave things be.
      if (!dialog.current?.isConnected || useProjectStore.getState().project.id !== old.id) return;
      await keepVersion(useProjectStore.getState().project, 'Before restoring');
      stopApp();
      useProjectStore.getState().applyProject(old);
      pushToast('Version restored. ↶ Undo goes back.', 'info', 8000);
      onClose();
    });

  return (
    <dialog ref={dialog} className="describe-app version-history" aria-labelledby="versions-title" onClose={onClose}>
      <h2 id="versions-title">🕘 Version history</h2>
      {!signedIn ? (
        <p>Sign in first: earlier versions are kept on your account.</p>
      ) : (
        <>
          <p className="hint">
            A copy is kept about every ten minutes while you work, and before anything replaces it. Restoring brings back the screens,
            blocks, variables and table columns, not the rows in tables. A table deleted more than 30 days ago comes back empty.
          </p>
          <form onSubmit={keep}>
            <label htmlFor="version-label">Keep the app as it is now</label>
            <div className="version-keep">
              <input
                id="version-label"
                className="field-input"
                maxLength={60}
                placeholder="Name it, such as “Before the demo”"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
              <button type="submit" className="btn" disabled={busy || !label.trim()}>
                Keep
              </button>
            </div>
          </form>
          {versions === null ? (
            !problem && (
              <p className="hint" role="status">
                Loading versions…
              </p>
            )
          ) : versions.length === 0 ? (
            <p className="hint">No earlier versions yet.</p>
          ) : (
            <ul className="version-list" aria-label="Versions">
              {versions.map((v) => {
                const when = new Date(v.savedAt).toLocaleString();
                return (
                  <li key={v.id}>
                    <span>
                      <b>{v.label ?? when}</b>
                      <span className="hint">
                        {v.label ? `${when} · ` : ''}
                        {v.name || 'Untitled'} · {count(v.screens, 'screen')}, {count(v.elements, 'element')}, {count(v.blocks, 'block')}
                      </span>
                    </span>
                    <button type="button" className="btn" disabled={busy} onClick={() => void restore(v)} aria-label={`Restore “${v.label ?? when}”`}>
                      Restore
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {problem && (
        <p className="describe-problem" role="alert">
          ⚠ {problem}
        </p>
      )}
      <button type="button" className="btn" onClick={onClose}>
        Close
      </button>
    </dialog>
  );
}
