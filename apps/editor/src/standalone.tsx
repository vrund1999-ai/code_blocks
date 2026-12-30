// The runtime of a downloaded app (QE-7): the app and nothing else, read from
// the page it's in. There's no editor and no server behind it.

import { parseProject } from '@code-blocks/engine/project';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { useProjectStore } from './model/projectStore';
import { browserMoved, startApp } from './runtime/controller';
import { AppView } from './runtime/Renderer';
import { useRuntimeStore } from './runtime/runtimeStore';
import './styles.css';

function StandaloneApp() {
  const screenId = useRuntimeStore((s) => s.screenId);
  const name = useProjectStore((s) => s.project.name);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => browserMoved(e.state);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return (
    <div className="published">
      {screenId && (
        <main className="published-app">
          <h1 className="visually-hidden">{name || 'Code Blocks app'}</h1>
          <AppView screenId={screenId} mode="run" />
        </main>
      )}
      <footer className="published-footer">Made with ◆ Code Blocks</footer>
    </div>
  );
}

const project = parseProject(JSON.parse(document.getElementById('app-project')!.textContent!));
useProjectStore.getState().loadProject(project);
startApp();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StandaloneApp />
  </StrictMode>,
);
