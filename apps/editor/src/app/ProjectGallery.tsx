// Every project as a card with a picture of its first screen, to find the one
// you're after (PL-6).

import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../data/authStore';
import { listSaved, listShared, openSaved, openSharedProject } from '../data/projectsApi';
import { openFromAccount, openShared } from '../data/projectSync';
import { listProjects, loadProject } from '../model/persistence';
import { useProjectStore } from '../model/projectStore';
import { stopApp } from '../runtime/controller';
import type { Project } from '../model/types';
import { ProjectThumbnail } from './ProjectThumbnail';

/** Account projects a picture is fetched for, newest first. */
const MOST_FETCHED = 24;

interface Card {
  id: string;
  name: string;
  updatedAt: number;
  /** Only on the account: there is no copy in this browser. */
  account: boolean;
  /** The owner's email, for a project someone shared with you. */
  from?: string;
}

/** The copy kept in this browser, if it can be read. */
function localCopy(id: string): Project | null {
  try {
    return loadProject(id);
  } catch {
    return null;
  }
}

export function ProjectGallery({
  onClose,
  onOpen,
  onError,
}: {
  onClose(): void;
  onOpen(project: Project): void;
  onError(name: string, err: unknown): void;
}) {
  const current = useProjectStore((s) => s.project);
  const signedIn = useAuthStore((s) => s.status === 'signed-in');
  const [local] = useState(listProjects);
  const [account, setAccount] = useState<Card[]>([]);
  const [shared, setShared] = useState<Card[]>([]);
  const [pictures, setPictures] = useState<Record<string, Project>>({});
  const [problem, setProblem] = useState('');
  const [search, setSearch] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => dialog.current?.showModal(), []);

  useEffect(() => {
    if (!signedIn) return;
    let closed = false;
    void (async () => {
      try {
        const saved = await listSaved();
        // Your own still show when what's shared with you can't be listed.
        const theirs = (await listShared().catch(() => null))?.projects ?? [];
        if (closed) return;
        setAccount(saved.map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, account: true })));
        setShared(theirs.map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, account: true, from: p.owner })));
        // One at a time, so opening the gallery doesn't flood the server.
        const wanted = [
          ...saved.map((p) => ({ id: p.id, updatedAt: p.updatedAt, open: openSaved })),
          ...theirs.map((p) => ({ id: p.id, updatedAt: p.updatedAt, open: openSharedProject })),
        ].sort((a, b) => b.updatedAt - a.updatedAt);
        for (const p of wanted.slice(0, MOST_FETCHED)) {
          // A picture that can't be fetched leaves its card blank.
          const found = await p.open(p.id).catch(() => null);
          if (closed) return;
          if (found) setPictures((all) => ({ ...all, [p.id]: found.project }));
        }
      } catch (err) {
        if (!closed) setProblem((err as Error).message);
      }
    })();
    return () => void (closed = true);
  }, [signedIn]);

  // The account's list, then what only this browser has.
  const cards: Card[] = [
    ...account,
    ...shared,
    ...local.filter((p) => !account.some((a) => a.id === p.id)).map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, account: false })),
  ].sort((a, b) => b.updatedAt - a.updatedAt);
  const wanted = search.trim().toLowerCase();
  const shown = cards.filter((c) => (c.name || 'Untitled').toLowerCase().includes(wanted));
  const picture = (c: Card) => {
    if (c.id === current.id) return current;
    if (pictures[c.id]) return pictures[c.id];
    return c.account ? null : localCopy(c.id);
  };

  const open = (c: Card) => {
    if (c.id !== current.id) {
      if (c.from) {
        stopApp();
        openShared(c.id).catch((err) => onError(c.name, err));
      } else if (c.account) openFromAccount(c.id).catch((err) => onError(c.name, err));
      else {
        try {
          const loaded = loadProject(c.id);
          if (loaded) onOpen(loaded);
        } catch (err) {
          onError(c.name, err);
        }
      }
    }
    onClose();
  };

  return (
    <dialog ref={dialog} className="describe-app project-gallery" aria-labelledby="gallery-title" onClose={onClose}>
      <h2 id="gallery-title">🖼 All projects</h2>
      <input
        type="search"
        className="field-input"
        aria-label="Search projects"
        placeholder="Search by name…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {problem && (
        <p className="hint" role="status">
          ⚠ {problem}
        </p>
      )}
      {shown.length === 0 ? (
        <p className="hint">{cards.length ? 'No project has that in its name.' : 'No saved projects yet.'}</p>
      ) : (
        <ul className="gallery" aria-label="Projects">
          {shown.map((c) => {
            const project = picture(c);
            return (
              <li key={c.id}>
                <button type="button" className="gallery-card" aria-current={c.id === current.id || undefined} onClick={() => open(c)}>
                  {project ? <ProjectThumbnail project={project} /> : <span className="thumb blank" aria-hidden="true" />}
                  <b>{c.name || 'Untitled'}</b>
                  <span className="hint">{c.id === current.id ? 'Open now' : c.from ? `From ${c.from}` : new Date(c.updatedAt).toLocaleDateString()}</span>
                </button>
              </li>
            );
          })}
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
