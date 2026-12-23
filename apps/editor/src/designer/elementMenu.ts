// The right-click menu of an element, on the canvas and in the Layers panel.

import { copyOrCut, MOD_KEY, pasteCopied } from '../app/clipboardActions';
import { openContextMenu, type MenuItem } from '../app/contextMenuStore';
import { selectedElementIds, useProjectStore } from '../model/projectStore';
import { findInProject, findParent, layerMoveTarget, topElements } from '../model/tree';

const MOVES = [
  ['Move up', 'ArrowUp'],
  ['Move down', 'ArrowDown'],
  ['Move into box above', 'ArrowRight'],
  ['Move out of box', 'ArrowLeft'],
] as const;

/**
 * Opens an element's menu. Right-clicking one of several selected elements acts
 * on them all; any other element is selected alone first. `rename` adds a
 * Rename item.
 */
export function openElementMenu(id: string, at: { x: number; y: number }, rename?: () => void) {
  const s = useProjectStore.getState();
  const found = findInProject(s.project, id);
  if (!found) return;
  const { el, screen } = found;
  const selected = selectedElementIds(s.selection);
  const several = selected.length > 1 && selected.includes(id);
  if (!several) s.select({ kind: 'element', id });
  const paste: MenuItem = {
    label: 'Paste',
    keys: `${MOD_KEY}+V`,
    disabled: s.clipboard?.kind !== 'elements',
    run: () => void pasteCopied(),
  };
  const parent = findParent(screen.root, id);
  // A screen's background isn't inside anything, so it can only be pasted into.
  if (!parent) {
    openContextMenu({ ...at, label: `Actions for ${screen.name}`, items: [paste] });
    return;
  }
  const clipboard: MenuItem[] = [
    { label: 'Cut', keys: `${MOD_KEY}+X`, run: () => void copyOrCut('cut') },
    { label: 'Copy', keys: `${MOD_KEY}+C`, run: () => void copyOrCut('copy') },
    paste,
    { label: 'Duplicate', keys: `${MOD_KEY}+D`, run: () => void useProjectStore.getState().duplicateSelection() },
  ];
  if (several) {
    const count = topElements(screen.root, selected).length;
    openContextMenu({
      ...at,
      label: `Actions for ${selected.length} elements`,
      items: [
        ...clipboard,
        {
          label: count === 1 ? 'Delete' : `Delete ${count} elements`,
          keys: 'Delete',
          danger: true,
          separated: true,
          run: () => useProjectStore.getState().deleteElements(selected),
        },
      ],
    });
    return;
  }
  const items: MenuItem[] = [
    ...clipboard,
    ...(rename ? [{ label: 'Rename', keys: 'F2', run: rename }] : []),
    ...MOVES.map(([label, key], i): MenuItem => {
      const to = layerMoveTarget(screen.root, el.id, key);
      return {
        label,
        separated: i === 0,
        disabled: !to,
        run: () => to && useProjectStore.getState().moveElement(el.id, to.parentId, to.index),
      };
    }),
    {
      label: `Select ${parent === screen.root ? 'the screen' : parent.name}`,
      run: () => useProjectStore.getState().select({ kind: 'element', id: parent.id }),
    },
    { label: 'Delete', keys: 'Delete', danger: true, separated: true, run: () => useProjectStore.getState().deleteElement(el.id) },
  ];
  openContextMenu({ ...at, label: `Actions for ${el.name}`, items });
}
