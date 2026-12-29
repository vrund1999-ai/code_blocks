// The right-click menus of the Logic tab: blocks, wires, comments and empty space.

import { copyOrCut, MOD_KEY, pasteCopied } from '../app/clipboardActions';
import { openContextMenu } from '../app/contextMenuStore';
import { useProjectStore } from '../model/projectStore';
import { toggleBreakpoint, useDebugStore } from '../runtime/debugStore';
import { canPauseAt } from './canPauseAt';

type Point = { x: number; y: number };

/**
 * The menu of a block. Right-clicking one of several selected blocks acts on
 * them all; any other block is selected alone first.
 */
export function openBlockMenu(id: string, at: Point, group: (ids: string[]) => void) {
  const s = useProjectStore.getState();
  const current = s.selection?.kind === 'node' ? (s.selection.ids ?? [s.selection.id]) : [];
  const ids = current.includes(id) ? current : [id];
  // A block that was part of the selection keeps the comments selected with it.
  const notes = current.includes(id) ? s.selectedNotes : [];
  s.select({ kind: 'node', id, ids: ids.length > 1 ? ids : undefined });
  s.selectNotes(notes);
  const chosen = new Set(ids);
  const wires = s.project.graph.edges.filter((e) => chosen.has(e.source) || chosen.has(e.target)).map((e) => e.id);
  const many = ids.length > 1;
  const node = s.project.graph.nodes.find((n) => n.id === id);
  const pause =
    !many && node && canPauseAt(node.type)
      ? [{ label: useDebugStore.getState().breakpoints[id] ? 'Remove pause point' : 'Pause here when running', separated: true, run: () => toggleBreakpoint(id) }]
      : [];
  openContextMenu({
    ...at,
    label: many ? `Actions for ${ids.length} blocks` : 'Actions for this block',
    items: [
      { label: 'Cut', keys: `${MOD_KEY}+X`, run: () => void copyOrCut('cut') },
      { label: 'Copy', keys: `${MOD_KEY}+C`, run: () => void copyOrCut('copy') },
      { label: 'Duplicate', keys: `${MOD_KEY}+D`, run: () => void useProjectStore.getState().duplicateSelection() },
      { label: many ? 'Group these blocks' : 'Group this block', separated: true, run: () => group(ids) },
      ...pause,
      { label: 'Disconnect', disabled: !wires.length, separated: true, run: () => useProjectStore.getState().deleteEdges(wires) },
      {
        label: many ? `Delete ${ids.length} blocks` : 'Delete',
        keys: 'Delete',
        danger: true,
        separated: true,
        run: () => useProjectStore.getState().deleteNodes(ids),
      },
    ],
  });
}

/** The menu of a sticky note or a group frame. Deleting a frame leaves its blocks. */
export function openNoteMenu(id: string, at: Point) {
  const s = useProjectStore.getState();
  const note = s.project.graph.notes?.find((n) => n.id === id);
  if (!note) return;
  const frame = note.kind === 'frame';
  if (!s.selectedNotes.includes(id)) {
    s.select(null);
    s.selectNotes([id]);
  }
  openContextMenu({
    ...at,
    label: frame ? 'Actions for this group' : 'Actions for this comment',
    items: [
      { label: frame ? 'Cut with its blocks' : 'Cut', keys: `${MOD_KEY}+X`, run: () => void copyOrCut('cut') },
      { label: frame ? 'Copy with its blocks' : 'Copy', keys: `${MOD_KEY}+C`, run: () => void copyOrCut('copy') },
      { label: frame ? 'Duplicate with its blocks' : 'Duplicate', keys: `${MOD_KEY}+D`, run: () => void useProjectStore.getState().duplicateSelection() },
      {
        separated: true,
        label: frame ? 'Remove group, keep blocks' : 'Delete comment',
        keys: 'Delete',
        danger: true,
        run: () => useProjectStore.getState().deleteNodes([id]),
      },
    ],
  });
}

export function openWireMenu(id: string, at: Point) {
  openContextMenu({
    ...at,
    label: 'Actions for this wire',
    items: [{ label: 'Delete wire', danger: true, run: () => useProjectStore.getState().deleteEdges([id]) }],
  });
}

/** The menu of empty space. `graphPoint` is the same spot on the graph, for pasting there. */
export function openCanvasMenu(
  at: Point,
  graphPoint: Point,
  actions: { tidy: () => void; comment: () => void; group: () => void },
) {
  const s = useProjectStore.getState();
  openContextMenu({
    ...at,
    label: 'Actions for the canvas',
    items: [
      {
        label: 'Paste here',
        disabled: s.clipboard?.kind !== 'nodes',
        run: () => void pasteCopied(graphPoint),
      },
      { label: 'Add comment here', separated: true, run: actions.comment },
      { label: 'Add group here', run: actions.group },
      { label: 'Tidy up', separated: true, disabled: s.project.graph.nodes.length < 2, run: actions.tidy },
    ],
  });
}
