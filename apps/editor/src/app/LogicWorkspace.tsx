// The Logic tab: the block palette, the graph and the live preview. It's
// loaded on its own (see App), since React Flow is most of the editor's size.

import { ReactFlowProvider } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useEffect, useState } from 'react';
import { DEVICES, DeviceFrame } from '../designer/DesignCanvas';
import { DebugBar } from '../logic/DebugBar';
import { LogicCanvas } from '../logic/LogicCanvas';
import { NodePalette } from '../logic/NodePalette';
import { RunLog } from '../logic/RunLog';
import { useProjectStore } from '../model/projectStore';
import { useRunLog } from '../runtime/runLog';
import { AppView } from '../runtime/Renderer';
import { useRuntimeStore } from '../runtime/runtimeStore';
import { Inspector } from './Inspector';
import { VariablesPanel } from './SidePanels';

export function LogicWorkspace() {
  return (
    <ReactFlowProvider>
      <main className="workspace">
        <aside className="sidebar" aria-label="Blocks and variables">
          <NodePalette />
          <VariablesPanel />
        </aside>
        <div className="logic-area">
          <LogicCanvas />
          <DebugBar />
          <LogicPreview />
        </div>
        <Inspector />
      </main>
    </ReactFlowProvider>
  );
}

/** Live app preview docked beside the logic graph, with the run log under it. */
function LogicPreview() {
  const running = useRuntimeStore((s) => s.running);
  const runScreen = useRuntimeStore((s) => s.screenId);
  const screenId = useProjectStore((s) => s.activeScreenId);
  // On a narrow window the preview would leave no room for the blocks, so it
  // starts hidden, and opens over them.
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 1101px)').matches);
  // Asking to see a server run's steps brings back a hidden Run log.
  const source = useRunLog((s) => s.source);
  useEffect(() => {
    if (source) setOpen(true);
  }, [source]);
  if (!open) {
    return (
      <button className="preview-tab" onClick={() => setOpen(true)}>
        📱 Show preview
      </button>
    );
  }
  return (
    <div className="logic-preview">
      <div className="logic-preview-head">
        <span>{running ? '▶ Your app (running)' : 'Preview'}</span>
        <button className="icon-btn" onClick={() => setOpen(false)} title="Hide preview" aria-label="Hide preview">
          ✕
        </button>
      </div>
      {!running && <p className="hint">Press ▶ Run, then use the app here and watch your blocks light up.</p>}
      <div className="logic-preview-body">
        <DeviceFrame width={DEVICES.phone.width} title={running ? 'Running' : 'Preview'}>
          <AppView screenId={running && runScreen ? runScreen : screenId} mode={running ? 'run' : 'static'} />
        </DeviceFrame>
      </div>
      <RunLog />
    </div>
  );
}
