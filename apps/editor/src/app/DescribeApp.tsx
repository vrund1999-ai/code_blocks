// The "Describe your app" and "Change this app" dialogs. A description goes to
// Claude through the server. A new app opens as its own project; changes to the
// open one are listed first, and made only when the person says so.

import { MAX_DESCRIPTION, MAX_OUTLINE } from '@code-blocks/engine/appSpec';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuthStore } from '../data/authStore';
import { changeApp, generateApp, generateStatus } from '../data/generateApi';
import { applyChanges, type Changed } from '../model/applyChanges';
import { buildProject } from '../model/fromSpec';
import { useProjectStore } from '../model/projectStore';
import { describeProject } from '../model/toSpec';
import { pushToast } from '../runtime/runtimeStore';
import type { Project } from '../model/types';

interface Proposal extends Changed {
  summary: string;
  /** The project the changes were made from. */
  from: Project;
}

const WORDING = {
  new: {
    title: '✨ Describe your app',
    question: 'What should your app do?',
    example: 'A tip calculator: type the bill, slide to pick the tip, and see what each person pays.',
    sent: 'Your description is sent to Claude, an AI made by Anthropic, to build a new project. Don’t include private details.',
    button: 'Build it',
    working: 'Building… this can take a minute',
    left: (n: number) => ` You can build ${n} more today.`,
  },
  change: {
    title: '🪄 Change this app',
    question: 'What should change?',
    example: 'Add a button that clears the list.',
    sent: 'What you type, and this app’s screens, words, variables, table columns and blocks, are sent to Claude, an AI made by Anthropic. Table rows, secrets and the addresses in web request blocks are not. Nothing changes until you accept.',
    button: 'Suggest changes',
    working: 'Working… this can take a minute',
    left: (n: number) => ` You have ${n} left today.`,
  },
};

interface Props {
  mode: 'new' | 'change';
  /** What the description box starts with. */
  text?: string;
  onBuilt(project: Project): void;
  /** Makes the accepted changes to the open project. */
  onChange(project: Project): void;
  onClose(): void;
}

export function DescribeApp({ mode, text = '', onBuilt, onChange, onClose }: Props) {
  const words = WORDING[mode];
  const signedIn = useAuthStore((s) => s.status === 'signed-in');
  const [status, setStatus] = useState<{ available: boolean; remaining: number } | null>(null);
  const [problem, setProblem] = useState('');
  const [description, setDescription] = useState(text);
  const [working, setWorking] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  // Closing the dialog stops waiting, so nothing happens out of nowhere.
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    return () => request.current?.abort();
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    generateStatus().then(setStatus, (err: Error) => setProblem(err.message));
  }, [signedIn]);

  const build = async (abort: AbortController) => {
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
  };

  const suggest = async (abort: AbortController) => {
    const from = useProjectStore.getState().project;
    const outline = describeProject(from);
    if (JSON.stringify(outline).length > MAX_OUTLINE) throw new Error('This app is too big to be changed this way.');
    const res = await changeApp(description, outline, abort.signal);
    if (abort.signal.aborted) return;
    setProposal({ ...applyChanges(from, res.changes), summary: res.changes.summary, from });
    setStatus({ available: true, remaining: res.remaining });
    setWorking(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const abort = new AbortController();
    request.current = abort;
    setWorking(true);
    setProblem('');
    try {
      await (mode === 'new' ? build(abort) : suggest(abort));
    } catch (err) {
      if (abort.signal.aborted) return;
      setProblem((err as Error).message);
      setWorking(false);
      generateStatus().then(setStatus, () => {});
    }
  };

  const accept = ({ project, from }: Proposal) => {
    // The project can change under an open dialog, say from another tab.
    if (useProjectStore.getState().project !== from) {
      setProposal(null);
      setProblem('The app changed while you were deciding. Ask again.');
      return;
    }
    onChange(project);
    pushToast('Changes made. ↶ Undo takes them all back.', 'info', 8000);
    onClose();
  };

  const ready = signedIn && status?.available;

  return (
    <dialog ref={dialog} className="describe-app" aria-labelledby="describe-title" onClose={onClose}>
      <h2 id="describe-title">{words.title}</h2>
      {!signedIn ? (
        <p>Sign in first: each request costs the server money, so it needs an account.</p>
      ) : status && !status.available ? (
        <p>This isn’t set up on this server.</p>
      ) : proposal ? (
        <div>
          <p>{proposal.summary}</p>
          {proposal.done.length > 0 ? (
            <ul className="describe-changes" aria-label="Changes">
              {proposal.done.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          ) : (
            <p>There’s nothing to change.</p>
          )}
          {proposal.skipped > 0 && <p className="describe-problem">⚠ Some of the changes couldn’t be made. Check the app over if you apply these.</p>}
          {proposal.done.length > 0 && (
            <button type="button" className="btn primary" onClick={() => accept(proposal)}>
              Apply changes
            </button>
          )}{' '}
          <button type="button" className="btn" onClick={() => setProposal(null)}>
            Ask differently
          </button>
        </div>
      ) : (
        <form onSubmit={(e) => void submit(e)}>
          <label htmlFor="describe-text">{words.question}</label>
          <textarea
            id="describe-text"
            className="field-input"
            rows={5}
            maxLength={MAX_DESCRIPTION}
            placeholder={words.example}
            value={description}
            disabled={working}
            onChange={(e) => setDescription(e.target.value)}
            autoFocus
          />
          <p className="hint">
            {words.sent}
            {status && words.left(status.remaining)}
          </p>
          <button className="btn primary" type="submit" disabled={!ready || working || !description.trim() || status.remaining < 1}>
            {working ? words.working : words.button}
          </button>
        </form>
      )}
      {problem && (
        <p className="describe-problem" role="alert">
          ⚠ {problem}
        </p>
      )}
      <button type="button" className="btn" onClick={onClose}>
        {working ? 'Cancel' : 'Close'}
      </button>
    </dialog>
  );
}
