import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../data/authStore';
import { deleteSaved, keepVersion, listSaved, listShared, type SavedProjectMeta, type SharedProjectMeta } from '../data/projectsApi';
import {
  keepThisCopy,
  makeOwnCopy,
  openFromAccount,
  openInEditor,
  openNewestCopy,
  openShared,
  startEditing,
  stopEditing,
  takeOver,
  useSaveStore,
  watchOwn,
} from '../data/projectSync';
import { useTogether } from '../data/together';
import {
  deleteProject,
  downloadProject,
  listProjects,
  loadProject as loadSaved,
  parseImported,
  type ProjectMeta,
} from '../model/persistence';
import { useProjectStore } from '../model/projectStore';
import { startApp, stopApp } from '../runtime/controller';
import { pushToast, useRuntimeStore } from '../runtime/runtimeStore';
import { TEMPLATES } from '../templates';
import { AccountMenu } from './AccountMenu';
import { DescribeApp } from './DescribeApp';
import { downloadPage } from './downloadPage';
import { closeDescribe, openDescribe, useDescribeStore } from './describeStore';
import { ProjectGallery } from './ProjectGallery';
import { PublishMenu } from './PublishMenu';
import { ServerMenu } from './ServerMenu';
import { ShareDialog } from './ShareDialog';
import { VersionHistory } from './VersionHistory';
import type { Project } from '../model/types';
import { focusBlock } from '../logic/focus';
import { openTutorial } from './Tutorial';
import { useFitToolbar } from './useFitToolbar';

/** Opens a project; `replace` saves it over the account's copy, for imported files. */
function openProject(p: Project, replace = false) {
  stopApp();
  openInEditor(p, { replace });
}

const showError = (name: string, err: unknown) =>
  pushToast(`“${name || 'Untitled'}” can’t be opened. ${(err as Error).message}`, 'error', 8000);

function ProjectRow({
  project,
  current,
  onOpen,
  onDelete,
}: {
  project: Pick<ProjectMeta, 'id' | 'name' | 'updatedAt'>;
  current: boolean;
  onOpen(): void;
  onDelete(): void;
}) {
  return (
    <div className={`menu-item project ${current ? 'current' : ''}`}>
      <button className="link" onClick={onOpen}>
        {project.name || 'Untitled'}
        <span className="hint">{new Date(project.updatedAt).toLocaleString()}</span>
      </button>
      {!current && (
        <button
          className="icon-btn"
          title="Delete project"
          aria-label={`Delete project “${project.name || 'Untitled'}”`}
          onClick={onDelete}
        >
          🗑
        </button>
      )}
    </div>
  );
}

interface ProjectsMenuProps {
  onClose(): void;
  onDescribe(mode: 'new' | 'change'): void;
  onHistory(): void;
  onGallery(): void;
  onShare(): void;
}

function ProjectsMenu({ onClose, onDescribe, onHistory, onGallery, onShare }: ProjectsMenuProps) {
  const current = useProjectStore((s) => s.project.id);
  // Someone else's, or yours while another person is editing it.
  const viewing = useProjectStore((s) => s.viewing);
  const theirs = useTogether((s) => !!s.together && s.together.id === current && s.together.role !== 'owner');
  const locked = !!viewing || theirs;
  const [shared, setShared] = useState<{ projects: SharedProjectMeta[]; needsConfirm: boolean }>({ projects: [], needsConfirm: false });
  const signedIn = useAuthStore((s) => s.status === 'signed-in');
  const [local, setLocal] = useState(listProjects);
  const [account, setAccount] = useState<SavedProjectMeta[] | null>(null);
  const [accountProblem, setAccountProblem] = useState('');

  useEffect(() => {
    if (!signedIn) return;
    listSaved().then(setAccount, (err: Error) => setAccountProblem(err.message));
    // A problem reaching the server already shows for your own projects.
    listShared().then(setShared, () => {});
  }, [signedIn]);

  const openLocal = (p: ProjectMeta) => {
    try {
      const loaded = loadSaved(p.id);
      if (loaded) openProject(loaded);
    } catch (err) {
      showError(p.name, err);
    }
    onClose();
  };
  const localRow = (p: ProjectMeta) => (
    <ProjectRow
      key={p.id}
      project={p}
      current={p.id === current}
      onOpen={() => openLocal(p)}
      onDelete={() => {
        deleteProject(p.id);
        setLocal(listProjects());
      }}
    />
  );
  const browserOnly = local.filter((p) => !account?.some((a) => a.id === p.id));

  return (
    <div className="menu">
      <button
        className="menu-item"
        onClick={() => {
          onGallery();
          onClose();
        }}
      >
        <b>🖼 All projects</b>
        <span className="hint">See them with pictures, and search by name.</span>
      </button>
      <div className="menu-title">This app</div>
      {!theirs && signedIn && (
        <button
          className="menu-item"
          onClick={() => {
            onShare();
            onClose();
          }}
        >
          <b>👥 Share</b>
          <span className="hint">Invite people by email to look at this app, or to edit it.</span>
        </button>
      )}
      {!locked && (
        <>
      <button
        className="menu-item"
        onClick={() => {
          onDescribe('change');
          onClose();
        }}
      >
        <b>🪄 Change this app</b>
        <span className="hint">Say what to add or fix, and check the changes first.</span>
      </button>
      <button
        className="menu-item"
        onClick={() => {
          onHistory();
          onClose();
        }}
      >
        <b>🕘 Version history</b>
        <span className="hint">Go back to how this app was earlier.</span>
      </button>
        </>
      )}
      <button
        className="menu-item"
        onClick={() => {
          void downloadPage(useProjectStore.getState().project);
          onClose();
        }}
      >
        <b>🌐 Download as a web page</b>
        <span className="hint">One file that runs the app by itself, without the editor.</span>
      </button>
      <div className="menu-title">Start something new</div>
      <button
        className="menu-item"
        onClick={() => {
          onDescribe('new');
          onClose();
        }}
      >
        <b>✨ Describe your app</b>
        <span className="hint">Say what you want, and get a first version to change.</span>
      </button>
      {TEMPLATES.map((t) => (
        <button
          key={t.id}
          className="menu-item"
          onClick={() => {
            openProject(t.create());
            onClose();
          }}
        >
          <b>{t.name}</b>
          <span className="hint">{t.description}</span>
        </button>
      ))}
      <button
        className="menu-item"
        onClick={() => {
          openTutorial();
          onClose();
        }}
      >
        <b>🎓 Tutorial</b>
        <span className="hint">Build your first app, step by step.</span>
      </button>
      {signedIn ? (
        <>
          <div className="menu-title">On your account</div>
          {account === null ? (
            <p className="hint menu-note" role="status">
              {accountProblem ? `⚠ ${accountProblem}` : 'Loading your projects…'}
            </p>
          ) : account.length === 0 ? (
            <p className="hint menu-note">Nothing saved yet. The projects you work on are saved here.</p>
          ) : (
            account.map((p) => (
              <ProjectRow
                key={p.id}
                project={p}
                current={p.id === current}
                onOpen={() => {
                  openFromAccount(p.id).catch((err) => showError(p.name, err));
                  onClose();
                }}
                onDelete={async () => {
                  try {
                    await deleteSaved(p.id);
                    deleteProject(p.id);
                    setAccount((list) => list && list.filter((a) => a.id !== p.id));
                    setLocal(listProjects());
                  } catch (err) {
                    pushToast((err as Error).message, 'error', 5000);
                  }
                }}
              />
            ))
          )}
          {(shared.projects.length > 0 || shared.needsConfirm) && <div className="menu-title">Shared with you</div>}
          {shared.needsConfirm && <p className="hint menu-note">Confirm your email address (👤) to see what was shared with you.</p>}
          {shared.projects.map((p) => (
            <div key={p.id} className={`menu-item project ${p.id === current ? 'current' : ''}`}>
              <button
                className="link"
                onClick={() => {
                  stopApp();
                  openShared(p.id).catch((err) => showError(p.name, err));
                  onClose();
                }}
              >
                {p.name || 'Untitled'}
                <span className="hint">
                  From {p.owner}, {p.role === 'edit' ? 'to edit' : 'to look at'}
                </span>
              </button>
            </div>
          ))}
          {account !== null && browserOnly.length > 0 && (
            <>
              <div className="menu-title">In this browser only</div>
              <p className="hint menu-note">Opening one saves it to your account.</p>
              {browserOnly.map(localRow)}
            </>
          )}
        </>
      ) : (
        <>
          <div className="menu-title">Your projects</div>
          {local.map(localRow)}
          <p className="hint menu-note">Saved in this browser. Sign in to keep projects on your account and open them anywhere.</p>
        </>
      )}
    </div>
  );
}

/** For a project others are working on: whose turn it is, and what you can do about it. */
function TogetherStatus() {
  const id = useProjectStore((s) => s.project.id);
  const viewing = useProjectStore((s) => s.viewing);
  const found = useTogether((s) => s.together);
  const t = found?.id === id ? found : null;
  const [busy, setBusy] = useState(false);
  const act = (fn: () => Promise<unknown>) => () => {
    setBusy(true);
    fn()
      .catch((err: Error) => pushToast(err.message, 'error', 6000))
      .finally(() => setBusy(false));
  };

  if (t?.editing) {
    return (
      <span className="view-only">
        <SaveIndicator />
        <button className="btn small" disabled={busy} onClick={act(stopEditing)} title={`Hand it back to ${t.owner}`}>
          Done editing
        </button>
      </span>
    );
  }
  if (!viewing) return <SaveIndicator />;
  const mine = t?.role === 'owner';
  const words = t?.holder ? `${t.holder} is editing` : 'View only';
  return (
    <span className="view-only" role="status" title={mine ? words : `Shared by ${viewing.owner}. ${words}.`}>
      👁 <span className={t?.holder ? 'holder' : 'tool-label'}>{words}</span>
      {mine ? (
        <button className="btn small" disabled={busy} onClick={act(takeOver)}>
          Take over
        </button>
      ) : (
        <>
          {t?.role === 'edit' && !t.holder && (
            <button className="btn small" disabled={busy} onClick={act(startEditing)}>
              Start editing
            </button>
          )}
          <button className="btn small" onClick={makeOwnCopy}>
            Make a copy
          </button>
        </>
      )}
    </span>
  );
}

/** Says where the open project is saved, and asks what to do when it was changed elsewhere. */
function SaveIndicator() {
  const { status, problem } = useSaveStore();
  const [open, setOpen] = useState(false);
  if (status === 'idle') return null;
  if (status === 'conflict') {
    return (
      <div className="menu-anchor">
        <button className="save-status problem" onClick={() => setOpen(!open)} aria-expanded={open} title="Changed somewhere else">
          ⚠ <span className="tool-label status-words">Changed somewhere else</span>
        </button>
        {open && (
          <div className="menu save-conflict" role="dialog" aria-label="Which copy to keep">
            <p>{problem}</p>
            <p className="hint">Your changes here are kept in this browser until you choose.</p>
            <button
              className="btn"
              onClick={() => {
                setOpen(false);
                void openNewestCopy();
              }}
            >
              Open the newest copy
            </button>
            <button
              className="btn"
              onClick={() => {
                setOpen(false);
                keepThisCopy();
              }}
            >
              Keep this copy
            </button>
          </div>
        )}
      </div>
    );
  }
  // In a full toolbar only the icon shows (styles.css), so the words are also on hover.
  const [icon, words, detail] = {
    pending: ['', 'Saving…', ''],
    saving: ['', 'Saving…', ''],
    browser: ['', 'Saved in this browser', 'Sign in to keep projects on your account and open them in any browser.'],
    saved: ['☁', 'Saved to your account', ''],
    offline: ['⚠', 'Not saved to your account', `${problem} It’s kept in this browser for now.`],
    refused: ['⚠', 'Kept in this browser', problem],
  }[status];
  return (
    <span className={`save-status ${icon === '⚠' ? 'problem' : ''}`} data-status={status} role="status" title={detail || words}>
      {icon && `${icon} `}
      <span className="tool-label status-words">{words}</span>
    </span>
  );
}

export function Toolbar() {
  const name = useProjectStore((s) => s.project.name);
  const tab = useProjectStore((s) => s.tab);
  const canUndo = useProjectStore((s) => s.past.length > 0);
  const canRedo = useProjectStore((s) => s.future.length > 0);
  const { renameProject, setTab, undo, redo, select } = useProjectStore.getState();
  const running = useRuntimeStore((s) => s.running);
  const error = useRuntimeStore((s) => s.error);
  const [menu, setMenu] = useState(false);
  const describing = useDescribeStore((s) => s.request);
  const [history, setHistory] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [sharing, setSharing] = useState(false);
  const viewing = useProjectStore((s) => s.viewing);
  const projectId = useProjectStore((s) => s.project.id);
  const theirs = useTogether((s) => !!s.together && s.together.id === projectId && s.together.role !== 'owner');
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const barRef = useFitToolbar();

  // Escape or a click elsewhere closes the projects menu; Escape puts the keyboard back on its button.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenu(false);
      menuRef.current?.querySelector<HTMLButtonElement>(':scope > button')?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const showErrorBlock = () => {
    if (!error) return;
    setTab('logic');
    select({ kind: 'node', id: error.nodeId });
    focusBlock(error.nodeId);
  };

  return (
    <header className="toolbar" ref={barRef}>
      <h1 className="brand">
        <span className="logo" aria-hidden>
          ◆
        </span>{' '}
        <span className="brand-name">Code Blocks</span>
      </h1>
      <div className="menu-anchor" ref={menuRef}>
        <button className="btn" onClick={() => setMenu(!menu)} aria-expanded={menu}>
          📁 <span className="tool-label">Projects</span> ▾
        </button>
        {menu && <ProjectsMenu onClose={() => setMenu(false)} onDescribe={openDescribe} onHistory={() => setHistory(true)} onGallery={() => setGallery(true)} onShare={() => setSharing(true)} />}
      </div>
      {describing && (
        <DescribeApp
          mode={describing.mode}
          text={describing.text}
          onBuilt={(p) => openProject(p)}
          onChange={(p) => {
            stopApp();
            // Kept so it can be brought back after the undo history is gone. Best effort.
            keepVersion(useProjectStore.getState().project, 'Before “Change this app”').catch(() => {});
            useProjectStore.getState().applyProject(p);
          }}
          onClose={closeDescribe}
        />
      )}
      {sharing && (
        <ShareDialog
          onClose={() => {
            setSharing(false);
            void watchOwn(useProjectStore.getState().project.id);
          }}
        />
      )}
      {history && <VersionHistory onClose={() => setHistory(false)} />}
      {gallery && <ProjectGallery onClose={() => setGallery(false)} onOpen={openProject} onError={showError} />}
      <input className="project-name" value={name} onChange={(e) => renameProject(e.target.value)} aria-label="Project name" />
      <TogetherStatus />

      <div className="tabs">
        <button className={`tab ${tab === 'design' ? 'active' : ''}`} onClick={() => setTab('design')}>
          🎨 <span className="tool-label">Design</span>
        </button>
        <button className={`tab ${tab === 'logic' ? 'active' : ''}`} data-tour="logic-tab" onClick={() => setTab('logic')}>
          ⚡ <span className="tool-label">Logic</span>
        </button>
        <button className={`tab ${tab === 'data' ? 'active' : ''}`} onClick={() => setTab('data')}>
          ▦ <span className="tool-label">Data</span>
        </button>
      </div>

      <div className="spacer" />
      {error && (
        <button className="error-pill" onClick={showErrorBlock} title={error.message}>
          ⚠ <span className="tool-label">Problem in a block — show me</span>
        </button>
      )}
      <button className="btn icon" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" aria-keyshortcuts="Control+Z">
        ↶
      </button>
      <button
        className="btn icon"
        onClick={redo}
        disabled={!canRedo}
        title="Redo (Ctrl+Shift+Z)"
        aria-label="Redo"
        aria-keyshortcuts="Control+Shift+Z Control+Y"
      >
        ↷
      </button>
      <button className="btn" onClick={() => downloadProject(useProjectStore.getState().project)} title="Download as a file">
        ⬇ <span className="tool-label">Export</span>
      </button>
      <button className="btn" onClick={() => fileRef.current?.click()} title="Open a project file">
        ⬆ <span className="tool-label">Import</span>
      </button>
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try {
            openProject(parseImported(await file.text()), true);
          } catch (err) {
            pushToast((err as Error).message || 'Could not open that file.', 'error');
          }
        }}
      />
      {!viewing && !theirs && (
        <>
          <ServerMenu />
          <PublishMenu />
        </>
      )}
      {running ? (
        <button className="btn stop" onClick={stopApp}>
          ■ Stop
        </button>
      ) : (
        <button className="btn run" data-tour="run" onClick={startApp}>
          ▶ Run
        </button>
      )}
      <AccountMenu />
    </header>
  );
}
