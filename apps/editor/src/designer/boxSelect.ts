import type { UIElement } from '../model/types';

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const touches = (a: Rect, b: Rect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const holds = (a: Rect, b: Rect) => a.left <= b.left && a.right >= b.right && a.top <= b.top && a.bottom >= b.bottom;

/**
 * The elements a selection box picks: those it touches. A Box or List with
 * something in it is picked only when the whole of it is inside; otherwise the
 * box picks among what it holds.
 */
export function boxedIds(root: UIElement, box: Rect, rectOf: (id: string) => Rect | null): string[] {
  return root.children.flatMap((el) => {
    const r = rectOf(el.id);
    if (!r || !touches(box, r)) return [];
    if (!el.children.length || holds(box, r)) return [el.id];
    return boxedIds(el, box, rectOf);
  });
}
