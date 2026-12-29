// The warning at the bottom of a block, with ways to put it right.

import { openDescribe } from '../app/describeStore';
import { errorFixes, fixRequest, type Fix } from '../model/errorFixes';
import { useProjectStore } from '../model/projectStore';
import { useRuntimeStore } from '../runtime/runtimeStore';

function applyFix(nodeId: string, fix: Fix) {
  const { project, applyProject, deleteNodes } = useProjectStore.getState();
  if ('remove' in fix) deleteNodes([nodeId]);
  else {
    const next = structuredClone(project);
    fix.change(next);
    applyProject(next);
  }
  // An error from a run is about the block as it was.
  if (useRuntimeStore.getState().error?.nodeId === nodeId) useRuntimeStore.setState({ error: null });
}

export function BlockProblem({ nodeId, message }: { nodeId: string; message: string }) {
  const project = useProjectStore((s) => s.project);
  const fixes = errorFixes(project, nodeId);
  const request = fixes.length ? null : fixRequest(project, nodeId, message);
  return (
    <div className="block-problem">
      ⚠ {message}
      {(fixes.length > 0 || request) && (
        // Pressing a fix shouldn't also drag or select the block.
        <div className="block-fixes nodrag nopan" role="group" aria-label="Suggested fixes" onClick={(e) => e.stopPropagation()}>
          {fixes.map((fix) => (
            <button key={fix.label} type="button" className="block-fix" onClick={() => applyFix(nodeId, fix)}>
              {fix.label}
            </button>
          ))}
          {request && (
            <button type="button" className="block-fix" onClick={() => openDescribe('change', request)}>
              ✨ Ask Claude to fix it
            </button>
          )}
        </div>
      )}
    </div>
  );
}
