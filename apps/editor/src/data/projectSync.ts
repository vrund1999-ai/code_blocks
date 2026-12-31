// Where the open project is saved. Guests' projects are saved in this
// browser. Signed in, the project is saved to the account on the server
// (data/projectsApi.ts), so it can be opened from any browser; a copy is
// kept in this browser only while it can't be saved there.
//
// Each save to the account says which version it was based on, so a copy
// changed in another tab or browser isn't overwritten without asking.

import { parseProject } from '@code-blocks/engine/project';
import { create } from 'zustand';
import {
  forgetLocalCopy,
  lastProjectId,
  loadProject as loadLocal,
  localProject,
  saveProject as saveLocal,
  setLastProject,
} from '../model/persistence';
import { newId } from '../model/factory';
import { findElement } from '../model/tree';
import { onViewOnlyChange, useProjectStore } from '../model/projectStore';
import type { Project } from '../model/types';
import { pushToast, useRuntimeStore } from '../runtime/runtimeStore';
import { TEMPLATES } from '../templates';
import { ApiError, OfflineError } from './api';
import { onBeforeSignOut, refreshAuth, useAuthStore } from './authStore';
import {
  lockShared,
  openSaved,
  openSharedProject,
  ownLock,
  saveShared,
  saveToAccount,
  sharedStatus,
  takeOverLock,
  unlockShared,
  type ShareRole,
} from './projectsApi';
import { CHECK_MS, IDLE_MS, useTogether, type Together } from './together';

/**
 * - `idle`: nothing to say, such as for a new project not changed yet.
 * - `pending`: changed, and about to be saved.
 * - `browser`: saved in this browser (signed out).
 * - `saving` / `saved`: to the account.
 * - `offline`: the server can't be reached; kept in this browser for now.
 * - `refused`: the server won't save it (`problem` says why); kept in this browser.
 * - `conflict`: it was changed in another tab or browser. Saving waits until
 *   the person picks which copy to keep.
 */
export type SaveStatus = 'idle' | 'pending' | 'browser' | 'saving' | 'saved' | 'offline' | 'refused' | 'conflict';

interface SaveState {
  /** The open project is ready; until then the editor shows a loading message. */
  ready: boolean;
  status: SaveStatus;
  problem: string;
}

export const useSaveStore = create<SaveState>()(() => ({ ready: false, status: 'idle', problem: '' }));

/** The account's version of each project, as last opened or saved here. */
const versions = new Map<string, number>();
/** Projects the server refused to save because they're another account's. */
const refused = new Set<string>();
/** The project as last saved, so unchanged projects aren't sent again. */
let lastSaved: Project | null = null;
/** What's waiting to be sent: the latest copy of each project, so switching projects drops nothing. */
const queued = new Map<string, { project: Project; replace: boolean }>();
/** The open project is the starter one opened on boot, not changed yet, so it isn't kept anywhere. */
let starter = false;
/** Did boot open the starter project, as on a first visit? */
export const openedStarter = () => starter;
let pushing = false;

/** A project someone else shared is open: nothing of it is kept anywhere. */
const viewing = () => !!useProjectStore.getState().viewing;

/** What's known about sharing the project `id`, if it's the shared one. */
const together = (id = openId()) => {
  const t = useTogether.getState().together;
  return t?.id === id ? t : null;
};

const signedIn = () => useAuthStore.getState().status === 'signed-in';
const openId = () => useProjectStore.getState().project.id;
const setStatus = (projectId: string, status: SaveStatus, problem = '') => {
  if (openId() === projectId) useSaveStore.setState({ status, problem });
};

/** The account's version the copy here is based on; null if it was never saved there. */
const baseVersion = (id: string) => versions.get(id) ?? localProject(id)?.accountVersion ?? null;

/** Keeps the project in this browser, remembering the account's version it's based on. */
const keepHere = (project: Project) => saveLocal(project, baseVersion(project.id) ?? undefined);

/** Marks the open project as changed, before autosave waits a moment to save it. */
export function markChanged() {
  if (viewing()) return;
  lastChange = Date.now();
  starter = false;
  const { status, problem } = useSaveStore.getState();
  if (status === 'conflict') return;
  if (status !== 'pending') beforeChange = { status, problem };
  useSaveStore.setState({ status: 'pending', problem: '' });
}

/** The save status before the change autosave is waiting on, for when it's undone. */
let beforeChange: { status: SaveStatus; problem: string } | null = null;

/**
 * Saves the open project where it belongs. `replace` saves it to the account
 * even when it was changed elsewhere.
 */
export function saveCurrent({ replace = false } = {}) {
  const project = useProjectStore.getState().project;
  if (viewing()) return;
  const shared = together(project.id);
  if (shared && shared.role !== 'owner') {
    // Someone else's: saved to them, during your turn, and nowhere else.
    if (shared.editing && project !== lastSaved) {
      lastSaved = project;
      sendShared(project);
    }
    return;
  }
  if (project === lastSaved && !replace) {
    // Back to what was saved (a change, then undo): saved as it was before.
    // A save still being sent sets its own status when it's done.
    if (useSaveStore.getState().status === 'pending' && beforeChange && beforeChange.status !== 'saving') useSaveStore.setState(beforeChange);
    return;
  }
  lastSaved = project;
  starter = false;
  setLastProject(project.id);
  if (!signedIn()) {
    keepHere(project);
    return setStatus(project.id, 'browser');
  }
  const { status, problem } = useSaveStore.getState();
  if (refused.has(project.id)) {
    keepHere(project);
    return setStatus(project.id, 'refused', problem);
  }
  if (status === 'conflict' && !replace) return keepHere(project);
  queued.set(project.id, { project, replace });
  void push();
}

async function push() {
  if (pushing) return;
  pushing = true;
  try {
    for (const [id, { project, replace }] of queued) {
      // Taken out first: a change made while it's being sent goes to the back of the line.
      queued.delete(id);
      setStatus(project.id, 'saving');
      try {
        const { version } = await saveToAccount(project, replace ? 'any' : baseVersion(project.id));
        versions.set(project.id, version);
        forgetLocalCopy(project.id);
        if (!queued.has(id)) setStatus(id, 'saved');
      } catch (err) {
        await failed(project, err);
      }
    }
  } finally {
    pushing = false;
  }
}

async function failed(project: Project, err: unknown) {
  if (err instanceof ApiError && err.status === 423) {
    // Someone it's shared with is editing it now. Saved here until they're done.
    keepHere(project);
    queued.delete(project.id);
    if (openId() === project.id) setHeld(project.id, await holderOf(project.id));
    return setStatus(project.id, 'refused', err.message);
  }
  if (err instanceof ApiError && err.status === 409) {
    // Already saved, such as by a save that finished as the page was closed.
    try {
      const saved = await openSaved(project.id);
      if (JSON.stringify(saved.project) === JSON.stringify(project)) {
        versions.set(project.id, saved.version);
        forgetLocalCopy(project.id);
        return setStatus(project.id, 'saved');
      }
    } catch {
      // Treated as changed elsewhere.
    }
    keepHere(project);
    const next = queued.get(project.id);
    if (next && !next.replace) {
      keepHere(next.project);
      queued.delete(project.id);
    }
    return setStatus(project.id, 'conflict', err.message);
  }
  keepHere(project);
  if (err instanceof OfflineError) return setStatus(project.id, 'offline', err.message);
  if (err instanceof ApiError && err.status === 403) refused.add(project.id);
  setStatus(project.id, 'refused', (err as Error).message);
}

/**
 * Opens a project in the editor, first saving the one that's open.
 * `accountVersion` is set for a project just opened from the account. Any
 * other project is saved right away: to the account when signed in.
 */
export function openInEditor(project: Project, { accountVersion, replace = false }: { accountVersion?: number; replace?: boolean } = {}) {
  saveCurrent();
  leaveShared();
  starter = false;
  useProjectStore.getState().loadProject(project);
  useSaveStore.setState({ status: 'idle', problem: '' });
  if (accountVersion !== undefined) {
    versions.set(project.id, accountVersion);
    lastSaved = useProjectStore.getState().project;
    setLastProject(project.id);
    setStatus(project.id, 'saved');
  } else {
    saveCurrent({ replace });
  }
}

/**
 * Opens a project from the account, or the copy kept in this browser when
 * one couldn't be saved there yet. Rejects with a message to show.
 */
export async function openFromAccount(id: string) {
  const local = localProject(id) ? loadLocal(id) : null;
  if (local) return openInEditor(local);
  const saved = await openSaved(id);
  openInEditor(parseProject(saved.project), { accountVersion: saved.version });
  if (saved.editors) void watchOwn(id);
}

/** Opens a project someone shared with you, to look at. */
export async function openShared(id: string) {
  const saved = await openSharedProject(id);
  saveCurrent();
  showShared(id, saved);
}

function showShared(id: string, saved: { project: Project; version: number; owner: string; role: ShareRole; holder: string | null }) {
  leaveShared();
  starter = false;
  useProjectStore.getState().loadProject(parseProject(saved.project), { owner: saved.owner });
  lastSaved = useProjectStore.getState().project;
  delivered.add(lastSaved);
  versions.set(id, saved.version);
  setLastProject(id);
  useSaveStore.setState({ status: 'idle', problem: '' });
  follow({ id, role: saved.role, owner: saved.owner, editing: false, holder: saved.holder });
}

// Editing together: one person at a time (PL-4).

let checking: ReturnType<typeof setInterval> | undefined;
let lastChange = 0;
/** Saves to someone else's project go one after another, and its turn ends after them. */
let sharedSaves: Promise<void> = Promise.resolve();
/** Copies of someone else's project with nothing to lose: the server has them, or they're kept elsewhere. */
const delivered = new WeakSet<Project>();

function follow(t: Together) {
  clearInterval(checking);
  useTogether.setState({ together: t });
  checking = setInterval(() => void check(), CHECK_MS);
}

/** Forgets about the shared project that was open, ending your turn on it. */
function leaveShared() {
  const t = useTogether.getState().together;
  clearInterval(checking);
  if (!t) return;
  useTogether.setState({ together: null });
  keepUnsent(t);
  if (t.editing) sharedSaves = sharedSaves.then(() => unlockShared(t.id).then(() => {}, () => {}));
}

const update = (id: string, patch: Partial<Together>) => {
  const t = together(id);
  if (t) useTogether.setState({ together: { ...t, ...patch } });
};

/**
 * Before someone else's project leaves the screen: a change of yours that
 * didn't reach them is kept as a project of your own.
 */
function keepUnsent(t: Together) {
  const { project } = useProjectStore.getState();
  if (t.role === 'owner' || !(t.editing || t.unsent) || project.id !== t.id) return;
  // After the saves on their way, which may still deliver it.
  sharedSaves = sharedSaves.then(async () => {
    if (delivered.has(project)) return;
    delivered.add(project);
    const copy = { ...structuredClone(project), id: newId(), name: `Copy of ${project.name || 'Untitled'}` };
    await saveToAccount(copy, null).catch(() => saveLocal(copy));
    pushToast(`Your last changes couldn’t be saved, so they were kept in “${copy.name}”.`, 'error', 8000);
  });
}

/** Loads a newer copy of the open project, staying on the same tab and screen. */
function showCopy(project: Project, owner: string | null) {
  const { tab, activeScreenId, selection } = useProjectStore.getState();
  useProjectStore.getState().loadProject(project, owner === null ? undefined : { owner });
  const s = useProjectStore.getState();
  s.setTab(tab);
  if (project.screens.some((x) => x.id === activeScreenId)) s.setActiveScreen(activeScreenId);
  // What was selected stays selected, if it's all still there.
  const screen = project.screens.find((x) => x.id === activeScreenId);
  const there = (id: string) =>
    selection?.kind === 'node' ? project.graph.nodes.some((n) => n.id === id) : !!screen && !!findElement(screen.root, id);
  if (selection && (selection.ids ?? [selection.id]).every(there)) s.select(selection);
  lastSaved = useProjectStore.getState().project;
  delivered.add(lastSaved);
}

/** Your turn to edit a project shared with you, starting from its newest copy. */
export async function startEditing() {
  const t = together();
  if (!t) return;
  const turn = await lockShared(t.id);
  if (!together(t.id)) return void unlockShared(t.id).catch(() => {});
  // The newest copy replaces what's on screen.
  if (together(t.id)!.unsent) keepUnsent(together(t.id)!);
  update(t.id, { editing: true, holder: null, unsent: false });
  versions.set(t.id, turn.version);
  showCopy(parseProject(turn.project), null);
  lastChange = Date.now();
  useSaveStore.setState({ status: 'saved', problem: '' });
}

/** Saves what's left and hands the project back. */
export async function stopEditing() {
  const t = together();
  if (!t?.editing) return;
  saveCurrent();
  // A change the server turned down isn't sent again, so it stays on screen to be copied.
  const refusedChange = useSaveStore.getState().status === 'refused';
  update(t.id, { editing: false, unsent: refusedChange });
  if (refusedChange) warnUnsent();
  useProjectStore.getState().setViewing({ owner: t.owner });
  useSaveStore.setState({ status: 'idle', problem: '' });
  sharedSaves = sharedSaves.then(() => unlockShared(t.id).then(() => {}, () => {}));
  await sharedSaves;
}

const warnUnsent = () => pushToast('Your last changes couldn’t be saved. Keep them with “Make a copy”.', 'error', 8000);

/** The turn ended without being handed back: taken over, or no longer invited. */
function lostTurn(t: Together, why: string) {
  const unsent = useSaveStore.getState().status !== 'saved' || useProjectStore.getState().project !== lastSaved;
  update(t.id, { editing: false, unsent });
  useProjectStore.getState().setViewing({ owner: t.owner });
  useSaveStore.setState({ status: 'idle', problem: '' });
  pushToast(`${why} Changes not saved yet can be kept with “Make a copy”.`, 'error', 8000);
}

function sendShared(project: Project) {
  const { id } = project;
  setStatus(id, 'saving');
  sharedSaves = sharedSaves.then(async () => {
    try {
      const { version } = await saveShared(project, versions.get(id)!);
      versions.set(id, version);
      delivered.add(project);
      if (together(id)?.editing && lastSaved === project) setStatus(id, 'saved');
    } catch (err) {
      const t = together(id);
      if (!t) return;
      if (!t.editing) {
        // Handed back while this was on its way, and it didn't get there.
        if (!t.unsent && useProjectStore.getState().project === project) {
          update(id, { unsent: true });
          warnUnsent();
        }
        return;
      }
      if (err instanceof ApiError && (err.status === 423 || err.status === 404)) return lostTurn(t, err.message);
      // Sent again at the next check.
      if (err instanceof OfflineError) lastSaved = null;
      setStatus(id, err instanceof OfflineError ? 'offline' : 'refused', (err as Error).message);
    }
  });
}

/** Watches your own open project, when others may edit it. */
export async function watchOwn(id: string) {
  if (!signedIn()) return;
  const found = await ownLock(id).catch(() => null);
  if (!found || openId() !== id || (together(id) && together(id)!.role !== 'owner')) return;
  if (!found.editors && !found.holder) {
    if (together(id)) leaveShared();
    return setHeld(id, null);
  }
  if (!together(id)) follow({ id, role: 'owner', owner: useAuthStore.getState().user!.email, editing: false, holder: null });
  setHeld(id, found.holder);
  // Shows their changes as they're saved, unless a change of yours is waiting here.
  if (found.holder && found.version !== versions.get(id) && !localProject(id)) await refresh(id);
}

/** Loads the newest copy of a project that's only being looked at. Not while the app is running in the preview. */
async function refresh(id: string) {
  const t = together(id);
  if (!t || t.editing || t.unsent || useRuntimeStore.getState().running) return;
  const saved = t.role === 'owner' ? await openSaved(id) : await openSharedProject(id);
  if (!together(id) || together(id)!.editing || !useProjectStore.getState().viewing) return;
  versions.set(id, saved.version);
  showCopy(parseProject(saved.project), t.owner);
  useSaveStore.setState({ status: 'idle', problem: '' });
}

const holderOf = async (id: string) => (await ownLock(id).catch(() => null))?.holder ?? null;

/** Your project becomes read-only while someone else is editing it, and catches up when they're done. */
function setHeld(id: string, holder: string | null) {
  if (openId() !== id) return;
  const t = together(id);
  const before = t?.holder ?? null;
  if (!t && holder) follow({ id, role: 'owner', owner: useAuthStore.getState().user!.email, editing: false, holder });
  else update(id, { holder });
  if (holder === before) return;
  if (holder) {
    saveCurrent();
    useProjectStore.getState().setViewing({ owner: useAuthStore.getState().user!.email });
  } else {
    void catchUp(id);
  }
}

/** After someone else's turn: their changes are loaded, or yours that couldn't be saved are sent. */
async function catchUp(id: string) {
  if (localProject(id)) {
    useProjectStore.getState().setViewing(null);
    lastSaved = null;
    // Where the copies differ, this asks which to keep.
    useSaveStore.setState({ status: 'idle', problem: '' });
    return saveCurrent();
  }
  try {
    const saved = await openSaved(id);
    if (openId() !== id) return;
    versions.set(id, saved.version);
    showCopy(parseProject(saved.project), null);
    useSaveStore.setState({ status: 'saved', problem: '' });
  } catch (err) {
    useProjectStore.getState().setViewing(null);
    pushToast((err as Error).message, 'error', 5000);
  }
}

export async function takeOver() {
  const id = openId();
  await takeOverLock(id);
  setHeld(id, null);
}

async function check() {
  const t = together();
  if (!t) return leaveShared();
  if (t.role === 'owner') return watchOwn(t.id);
  try {
    if (t.editing) {
      if (Date.now() - lastChange >= IDLE_MS) {
        await stopEditing();
        return void pushToast('You stopped changing things, so your turn to edit ended.');
      }
      await lockShared(t.id);
      if (lastSaved === null) saveCurrent();
    } else {
      const found = await sharedStatus(t.id);
      update(t.id, { role: found.role, holder: found.holder });
      if (found.version !== versions.get(t.id)) await refresh(t.id);
    }
  } catch (err) {
    const now = together(t.id);
    if (!now || !(err instanceof ApiError && (err.status === 423 || err.status === 404 || err.status === 403))) return;
    if (now.editing) lostTurn(now, err.message);
    if (err.status === 404) {
      clearInterval(checking);
      update(t.id, { role: 'view', holder: null });
    }
  }
}

/** Makes the shared project that's open into a project of your own. */
export function makeOwnCopy() {
  const project = useProjectStore.getState().project;
  delivered.add(project);
  openInEditor({ ...structuredClone(project), id: newId(), name: `Copy of ${project.name || 'Untitled'}` });
  pushToast('This copy is yours to change. Table rows and secrets weren’t copied.');
}

onViewOnlyChange(() => {
  const t = together();
  const why =
    t?.role === 'owner'
      ? `${t.holder} is editing this project. “Take over” to change it.`
      : t?.role === 'edit' && !t.holder
        ? 'Press “Start editing” to change this project.'
        : 'You can only look at this project. Make a copy to change it.';
  pushToast(why, 'error');
});

/** Opens the account's copy of the open project, dropping the changes made here. */
export async function openNewestCopy() {
  const id = openId();
  try {
    const saved = await openSaved(id);
    forgetLocalCopy(id);
    lastSaved = null;
    useSaveStore.setState({ status: 'idle', problem: '' });
    useProjectStore.getState().loadProject(parseProject(saved.project));
    versions.set(id, saved.version);
    lastSaved = useProjectStore.getState().project;
    setStatus(id, 'saved');
  } catch (err) {
    pushToast((err as Error).message, 'error', 5000);
  }
}

/** Saves the copy here to the account, replacing the one changed elsewhere. */
export function keepThisCopy() {
  useSaveStore.setState({ status: 'saving', problem: '' });
  saveCurrent({ replace: true });
}

/** Before the page closes: work that wasn't sent yet is kept in this browser. */
export function saveBeforeClosing(event?: Event) {
  const project = useProjectStore.getState().project;
  const t = together(project.id);
  if (t?.editing) {
    const { status } = useSaveStore.getState();
    // The browser asks before closing on a change not sent yet.
    if (status !== 'saved') return event?.preventDefault();
    return void unlockShared(project.id, true).catch(() => {});
  }
  // A change that didn't reach its owner is only on screen.
  if (t?.unsent && !delivered.has(project)) return event?.preventDefault();
  if (viewing() || (t && t.role !== 'owner')) return;
  if (!signedIn()) return project === lastSaved ? undefined : saveLocal(project);
  if (project !== lastSaved || useSaveStore.getState().status !== 'saved') keepHere(project);
}

let booting: Promise<void> | null = null;

/** Finds who is signed in and opens the project opened last. Runs once. */
export const boot = () => (booting ??= openLast());

async function openLast() {
  await refreshAuth();
  const id = lastProjectId();
  let project: Project | null = null;
  try {
    project = id ? loadLocal(id) : null;
    if (!project && id && signedIn()) {
      try {
        const saved = await openSaved(id);
        project = parseProject(saved.project);
        versions.set(id, saved.version);
        lastSaved = null;
        useProjectStore.getState().loadProject(project);
        lastSaved = useProjectStore.getState().project;
        useSaveStore.setState({ ready: true, status: 'saved' });
        if (saved.editors) void watchOwn(id);
        return;
      } catch (err) {
        // Gone, or another account's: shared with this one, or else something new instead.
        if (!(err instanceof ApiError && (err.status === 404 || err.status === 403))) throw err;
        project = null;
        const shared = await openSharedProject(id).catch(() => null);
        if (shared) {
          showShared(id, shared);
          useSaveStore.setState({ ready: true });
          return;
        }
      }
    }
  } catch (err) {
    // Start with a template instead; a copy in this browser stays in the Projects menu.
    pushToast(`Your last project couldn’t be opened. ${(err as Error).message}`, 'error', 8000);
  }
  if (project) {
    lastSaved = useProjectStore.getState().project;
    openInEditor(project);
    void watchOwn(project.id);
  } else {
    useProjectStore.getState().loadProject(TEMPLATES.find((t) => t.id === 'hello')!.create());
    lastSaved = useProjectStore.getState().project;
    starter = true;
  }
  useSaveStore.setState({ ready: true });
}

// A change still waiting for autosave is sent to the account before signing
// out; otherwise it would be kept nowhere.
onBeforeSignOut(() => {
  if (useSaveStore.getState().status === 'pending') saveCurrent();
});

// Signing in saves the open project to the account; signing out stops
// saving it there.
useAuthStore.subscribe((s, prev) => {
  if (!useSaveStore.getState().ready || s.user?.id === prev.user?.id) return;
  refused.clear();
  versions.clear();
  useSaveStore.setState({ status: 'idle', problem: '' });
  const shared = together();
  clearInterval(checking);
  useTogether.setState({ together: null });
  if (viewing() || (shared && shared.role !== 'owner')) {
    // It was shared with the account that was signed in.
    useProjectStore.getState().loadProject(TEMPLATES.find((t) => t.id === 'hello')!.create());
    lastSaved = useProjectStore.getState().project;
    starter = true;
    return;
  }
  if (s.status === 'signed-in') {
    // An untouched starter project isn't kept anywhere, so it isn't sent either.
    if (!starter) {
      lastSaved = null;
      saveCurrent();
    }
  } else {
    // Saved in this browser from the next change on.
    lastSaved = useProjectStore.getState().project;
  }
});
