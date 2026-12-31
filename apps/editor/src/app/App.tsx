import { lazy, Suspense, useEffect } from 'react';
import { ComponentPalette } from '../designer/ComponentPalette';
import { DesignCanvas } from '../designer/DesignCanvas';
import { DesignDnd } from '../designer/DesignDnd';
import { LayersPanel } from '../designer/LayersPanel';
import { selectedElementIds, useProjectStore } from '../model/projectStore';
import { stopApp } from '../runtime/controller';
import { openAccountMenu, openedFromEmail, useAuthStore } from '../data/authStore';
import { boot, markChanged, openedStarter, openShared, saveBeforeClosing, saveCurrent, useSaveStore } from '../data/projectSync';
import { pushToast, useRuntimeStore } from '../runtime/runtimeStore';
import { copyOrCut, pasteCopied } from './clipboardActions';
import { ContextMenu } from './ContextMenu';
import { DataView } from './DataView';
import { Inspector } from './Inspector';
import { ScreensPanel, VariablesPanel } from './SidePanels';
import { Toolbar } from './Toolbar';
import { offerTutorialOnce, Tutorial } from './Tutorial';
import { longPressAsRightClick } from './longPress';
import { PhoneBar, useDrawer } from './PhoneBar';

// The Logic tab, with React Flow, is loaded on its own: once the editor is
// open, or right away when it's opened first.
const loadLogic = () => import('./LogicWorkspace');
const LogicWorkspace = lazy(() => loadLogic().then((m) => ({ default: m.LogicWorkspace })));

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

function useBootAndAutosave() {
  useEffect(() => {
    void boot();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsub = useProjectStore.subscribe((s, prev) => {
      if (s.project === prev.project || !useSaveStore.getState().ready) return;
      markChanged();
      clearTimeout(timer);
      timer = setTimeout(() => saveCurrent(), 400);
    });
    window.addEventListener('beforeunload', saveBeforeClosing);
    return () => {
      unsub();
      clearTimeout(timer);
      window.removeEventListener('beforeunload', saveBeforeClosing);
      stopApp();
    };
  }, []);
}

/** Copy, cut, paste and duplicate for the selected element or blocks. */
function clipboardShortcut(e: KeyboardEvent): boolean {
  const s = useProjectStore.getState();
  const key = e.key.toLowerCase();
  // Let the browser copy text the user has highlighted, such as in the preview.
  if ((key === 'c' || key === 'x') && window.getSelection()?.toString()) return false;
  if (key === 'c' || key === 'x') {
    return copyOrCut(key === 'c' ? 'copy' : 'cut');
  } else if (key === 'v') {
    return pasteCopied();
  } else if (key === 'd') {
    s.duplicateSelection();
  } else {
    return false;
  }
  return true;
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const s = useProjectStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        s.redo();
      } else if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a' && s.tab === 'design') {
        e.preventDefault();
        const screen = s.project.screens.find((x) => x.id === s.activeScreenId) ?? s.project.screens[0];
        s.selectElements(screen.root.children.map((c) => c.id));
      } else if (mod && !e.shiftKey && !e.altKey && 'cxvd'.includes(e.key.toLowerCase()) && e.key.length === 1) {
        // Ctrl+D would bookmark the page, so it is always taken.
        if (clipboardShortcut(e) || e.key.toLowerCase() === 'd') e.preventDefault();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && s.tab === 'design' && s.selection?.kind === 'element') {
        e.preventDefault();
        s.deleteElements(selectedElementIds(s.selection));
      } else if (e.key === 'Escape') {
        s.select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Opens the project an invitation linked to, once signed in with a confirmed address. */
function useSharedLink(ready: boolean) {
  const link = useAuthStore((s) => s.sharedLink);
  const status = useAuthStore((s) => s.status);
  const confirmed = useAuthStore((s) => !!s.user?.confirmed);
  useEffect(() => {
    if (!ready || !link || status === 'checking' || status === 'offline') return;
    if (status === 'guest' || !confirmed) {
      openAccountMenu();
      const what = status === 'guest' ? 'Sign in, or make an account,' : 'Confirm your email address';
      pushToast(`${what} with the address the invitation was sent to, and the project will open.`, 'info', 8000);
      return;
    }
    useAuthStore.setState({ sharedLink: null });
    stopApp();
    openShared(link).catch((err: Error) => pushToast(err.message, 'error', 8000));
  }, [ready, link, status, confirmed]);
}

function GlobalToasts() {
  const running = useRuntimeStore((s) => s.running);
  const toasts = useRuntimeStore((s) => s.toasts);
  if (running || toasts.length === 0) return null;
  return (
    <div className="global-toasts" role="region" aria-label="Notifications" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.message}
        </div>
      ))}
    </div>
  );
}

export function App() {
  useBootAndAutosave();
  useShortcuts();
  useEffect(() => longPressAsRightClick(), []);
  const tab = useProjectStore((s) => s.tab);
  const ready = useSaveStore((s) => s.ready);
  useSharedLink(ready);
  const [drawer, setDrawer] = useDrawer();
  useEffect(() => {
    if (!ready) return;
    // Only to have it ready: if this is cut short, opening the tab loads it again.
    loadLogic().catch(() => {});
    // A first visit offers the tutorial, once. Not over what an email's link opened.
    if (openedStarter() && !openedFromEmail) offerTutorialOnce();
  }, [ready]);

  if (!ready) {
    return (
      <div className="app boot" role="status">
        Opening your project…
      </div>
    );
  }
  return (
    <div className={drawer ? `app drawer-${drawer}` : 'app'}>
      <Toolbar />
      {tab === 'design' ? (
        <DesignDnd>
          <main className="workspace">
            <aside className="sidebar" aria-label="Elements, screens and variables">
              <ComponentPalette />
              <ScreensPanel />
              <LayersPanel />
              <VariablesPanel />
            </aside>
            <DesignCanvas />
            <Inspector />
          </main>
        </DesignDnd>
      ) : tab === 'data' ? (
        <DataView />
      ) : (
        <Suspense fallback={<main className="workspace" aria-busy="true" />}>
          <LogicWorkspace />
        </Suspense>
      )}
      <PhoneBar drawer={drawer} onPick={setDrawer} />
      <GlobalToasts />
      <ContextMenu />
      <Tutorial />
    </div>
  );
}
