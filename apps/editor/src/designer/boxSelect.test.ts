import { describe, expect, it } from 'vitest';
import { makeElement } from '../model/factory';
import { boxedIds, type Rect } from './boxSelect';

const rect = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom });

describe('selection box', () => {
  const root = makeElement('container', 'Screen');
  const title = makeElement('text', 'Title');
  const box = makeElement('container', 'Box');
  const inner = makeElement('button', 'Go');
  box.children.push(inner);
  root.children.push(title, box);
  const rects: Record<string, Rect> = {
    [title.id]: rect(0, 0, 100, 20),
    [box.id]: rect(0, 30, 100, 130),
    [inner.id]: rect(10, 40, 90, 60),
  };
  const pick = (r: Rect) => boxedIds(root, r, (id) => rects[id] ?? null);

  it('picks what it touches', () => {
    expect(pick(rect(50, 10, 200, 15))).toEqual([title.id]);
    expect(pick(rect(200, 0, 300, 100))).toEqual([]);
  });

  it('picks inside a box it only partly covers, and the box itself when it covers it all', () => {
    expect(pick(rect(0, 10, 50, 50))).toEqual([title.id, inner.id]);
    expect(pick(rect(0, 25, 100, 130))).toEqual([box.id]);
  });
});
