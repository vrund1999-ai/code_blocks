// Copy, cut, paste and duplicate, with their messages: for the keyboard and the menus.

import { useProjectStore } from '../model/projectStore';
import { pushToast } from '../runtime/runtimeStore';

export const MOD_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

/** "“Say Hello”" or "3 blocks": what the clipboard holds, for messages. */
function clipName(): string {
  const clip = useProjectStore.getState().clipboard;
  if (!clip) return 'nothing';
  if (clip.kind === 'elements') return clip.elements.length === 1 ? `“${clip.elements[0].name}”` : `${clip.elements.length} elements`;
  const count = (n: number, one: string, many: string) => (n === 0 ? [] : [n === 1 ? one : `${n} ${many}`]);
  return [
    ...count(clip.nodes.length, 'a block', 'blocks'),
    ...count(clip.notes.filter((n) => n.kind === 'note').length, 'a comment', 'comments'),
    ...count(clip.notes.filter((n) => n.kind === 'frame').length, 'a group', 'groups'),
  ].join(' and ');
}

/** Copies or cuts the selection and says so. False when there is nothing to take. */
export function copyOrCut(how: 'copy' | 'cut'): boolean {
  const s = useProjectStore.getState();
  const n = how === 'copy' ? s.copySelection() : s.cutSelection();
  if (!n) return false;
  pushToast(`${how === 'copy' ? 'Copied' : 'Cut'} ${clipName()}. Press ${MOD_KEY}+V to paste.`);
  return true;
}

/** Pastes, or says which tab to paste in. `at` is where the blocks go. False with nothing copied. */
export function pasteCopied(at?: { x: number; y: number }): boolean {
  const s = useProjectStore.getState();
  if (!s.clipboard) return false;
  if (!s.paste(at).length) {
    pushToast(
      s.clipboard.kind === 'elements'
        ? 'Elements can be pasted in the Design tab.'
        : 'Blocks can be pasted in the Logic tab.',
    );
  }
  return true;
}
