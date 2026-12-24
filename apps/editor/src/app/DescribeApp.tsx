// The "Describe your app" dialog: a description goes to Claude through the
// server, and what comes back opens as a new project.

import { MAX_DESCRIPTION } from '@code-blocks/engine/appSpec';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuthStore } from '../data/authStore';
import { generateApp, generateStatus } from '../data/generateApi';
import { buildProject } from '../model/fromSpec';
import { pushToast } from '../runtime/runtimeStore';
import type { Project } from '../model/types';

export function DescribeApp({ onBuilt, onClose }: { onBuilt(project: Project): void; onClose(): void }) {
  const signedIn = useAuthStore((s) => s.status === 'signed-in');
  const [status, setStatus] = useState<{ available: boolean; remaining: number } | null>(null);
  const [problem, setProblem] = useState('');
  const [description, setDescription] = useState('');
  const [building, setBuilding] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  // Closing the dialog stops waiting, so an app never opens out of nowhere.
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    return () => request.current?.abort();
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    generateStatus().then(setStatus, (err: Error) => setProblem(err.message));
  }, [signedIn]);

  const build = async (e: FormEvent) => {
    e.preventDefault();
    const abort = new AbortController();
    request.current = abort;
    setBuilding(true);
    setProblem('');
    try {
      const res = await generateApp(description, abort.signal);
      if (abort.signal.aborted) return;
      const { project, skipped } = buildProject(res.app);
      onBuilt(project);
      pushToast(
        skipped
          ? `“${project.name}” is ready, but some parts couldn’t be built. Check it over before using it.`
          : `“${project.name}” is ready. Press ▶ Run to try it.`,
        'info',
        8000,
      );
      onClose();
    } catch (err) {
      if (abort.signal.aborted) return;
      setProblem((err as Error).message);
      setBuilding(false);
      generateStatus().then(setStatus, () => {});
    }
  };

  const ready = signedIn && status?.available;

  return (
    <dialog ref={dialog} className="describe-app" aria-labelledby="describe-title" onClose={onClose}>
      <h2 id="describe-title">✨ Describe your app</h2>
      {!signedIn ? (
        <p>Sign in first: each app built this way costs the server money, so it needs an account.</p>
      ) : status && !status.available ? (
        <p>This isn’t set up on this server.</p>
      ) : (
        <form onSubmit={(e) => void build(e)}>
          <label htmlFor="describe-text">What should your app do?</label>
          <textarea
            id="describe-text"
            className="field-input"
            rows={5}
            maxLength={MAX_DESCRIPTION}
            placeholder="A tip calculator: type the bill, slide to pick the tip, and see what each person pays."
            value={description}
            disabled={building}
            onChange={(e) => setDescription(e.target.value)}
            autoFocus
          />
          <p className="hint">
            Your description is sent to Claude, an AI made by Anthropic, to build a new project. Don’t include private details.
            {status && ` You can build ${status.remaining} more today.`}
          </p>
          <button className="btn primary" type="submit" disabled={!ready || building || !description.trim() || status.remaining < 1}>
            {building ? 'Building… this can take a minute' : 'Build it'}
          </button>
        </form>
      )}
      {problem && (
        <p className="describe-problem" role="alert">
          ⚠ {problem}
        </p>
      )}
      <button type="button" className="btn" onClick={onClose}>
        {building ? 'Cancel' : 'Close'}
      </button>
    </dialog>
  );
}
