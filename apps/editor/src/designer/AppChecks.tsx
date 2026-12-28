import { useEffect, useMemo, useRef, useState } from 'react';
import { appIssues, type AppIssue } from '../model/appChecks';
import { useProjectStore } from '../model/projectStore';

/** The ♿ button on the canvas: how many accessibility problems the app has, and where. */
export function AppChecks() {
  const project = useProjectStore((s) => s.project);
  const issues = useMemo(() => appIssues(project), [project]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!issues.length) return null;

  const show = (issue: AppIssue) => {
    const s = useProjectStore.getState();
    if (issue.screenId) s.setActiveScreen(issue.screenId);
    s.select(issue.elementId ? { kind: 'element', id: issue.elementId } : null);
    setOpen(false);
  };

  return (
    <div className="app-checks" ref={ref}>
      <button type="button" className="chip app-checks-button" aria-expanded={open} onClick={() => setOpen(!open)}>
        ♿ {issues.length} to check
      </button>
      {open && (
        <ul className="app-checks-list" aria-label="Accessibility problems">
          {issues.map((issue, i) => (
            <li key={i}>
              <button type="button" onClick={() => show(issue)}>
                {issue.message}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
