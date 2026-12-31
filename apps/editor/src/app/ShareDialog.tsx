// Who can look at the open project: invite people by email, and take an
// invitation back.

import { useEffect, useRef, useState } from 'react';
import { listShares, removeShare, share, type Share, type ShareRole } from '../data/projectsApi';
import { useProjectStore } from '../model/projectStore';

export function ShareDialog({ onClose }: { onClose(): void }) {
  const id = useProjectStore((s) => s.project.id);
  const [shares, setShares] = useState<Share[] | null>(null);
  const [role, setRole] = useState<ShareRole>('view');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const failed = (err: Error) => setProblem(err.message);

  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    listShares(id).then((r) => setShares(r.shares), failed);
  }, [id]);

  return (
    <dialog ref={dialog} className="describe-app share-dialog" aria-labelledby="share-title" onClose={onClose}>
      <h2 id="share-title">👥 Share this project</h2>
      <p className="hint">
        People you invite can look at its screens and blocks, and make their own copy. Those who can edit also change yours, one
        person at a time. Nobody gets its table rows or secrets, and only you can publish, deploy or delete.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setProblem('');
          setMessage('');
          share(id, email, role)
            .then((r) => {
              setShares(r.shares);
              setMessage(r.message ?? '');
              setEmail('');
            }, failed)
            .finally(() => setBusy(false));
        }}
      >
        <label className="field-label" htmlFor="share-email">
          Their email
        </label>
        <input id="share-email" className="field-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        <label className="field-label" htmlFor="share-role">
          They
        </label>
        <select id="share-role" className="field-input" value={role} onChange={(e) => setRole(e.target.value as ShareRole)}>
          <option value="view">can look</option>
          <option value="edit">can edit</option>
        </select>
        {role === 'edit' && (
          <p className="hint">
            Invite only people you trust to edit: the blocks they add can use your secrets and rows once you deploy or publish.
          </p>
        )}
        <button type="submit" className="btn run" disabled={busy || !email.trim()}>
          Invite
        </button>
      </form>
      {message && (
        <p className="account-sent" role="status">
          {message}
        </p>
      )}
      {problem && (
        <div className="field-problem" role="alert">
          ⚠ {problem}
        </div>
      )}
      {shares && shares.length === 0 && <p className="hint">Not shared with anyone yet.</p>}
      {!!shares?.length && (
        <ul className="share-list" aria-label="Invited">
          {shares.map((s) => (
            <li key={s.email}>
              <span>
                {s.email} <span className="hint">{s.role === 'edit' ? 'can edit' : 'can look'}</span>
              </span>
              <button
                type="button"
                className="link-btn"
                aria-label={`Remove ${s.email}`}
                onClick={() => removeShare(id, s.email).then((r) => setShares(r.shares), failed)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="describe-actions">
        <button type="button" className="btn" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  );
}
