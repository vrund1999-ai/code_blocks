// The parts of the project that blocks show names from. A large graph has
// hundreds of blocks, so they mustn't all redraw on every change to it.

import { useMemo } from 'react';
import { useProjectStore } from './projectStore';
import type { Project } from './types';

/** The project, re-read only when its screens, variables or tables change. */
export function useNamedParts(): Project {
  const screens = useProjectStore((s) => s.project.screens);
  const variables = useProjectStore((s) => s.project.variables);
  const tables = useProjectStore((s) => s.project.tables);
  return useMemo(() => useProjectStore.getState().project, [screens, variables, tables]);
}
