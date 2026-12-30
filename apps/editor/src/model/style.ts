import type { CSSProperties } from 'react';
import { toNumber, toText } from '@code-blocks/engine/convert';

/** Shadow choices, from none to strong. */
export const SHADOWS: Record<string, string | undefined> = {
  none: undefined,
  soft: '0 1px 3px rgba(15, 23, 42, 0.14)',
  medium: '0 4px 14px rgba(15, 23, 42, 0.16)',
  strong: '0 12px 32px rgba(15, 23, 42, 0.24)',
};

/** Font choices. An empty choice keeps the font of the box around the element. */
export const FONTS: Record<string, string | undefined> = {
  '': undefined,
  sans: "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  mono: "ui-monospace, 'Cascadia Code', Consolas, 'Courier New', monospace",
  rounded: "ui-rounded, 'Segoe UI Rounded', 'Arial Rounded MT Bold', 'Nunito', system-ui, sans-serif",
  handwriting: "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive",
};

/** A size that depends on the room around: a share of it (“50%”) or what's left (“fill”). */
export function flexibleSize(v: unknown): 'fill' | `${number}%` | undefined {
  const s = toText(v).trim().toLowerCase();
  if (s === 'fill') return 'fill';
  const share = /^(\d+(?:\.\d+)?)\s*%$/.exec(s);
  return share && Number(share[1]) > 0 ? `${Number(share[1])}%` : undefined;
}

/** Whether a typed size means something: empty, pixels, a share or “fill”. */
export const isSize = (v: unknown) => toText(v).trim() === '' || /^\d+(\.\d+)?$/.test(toText(v).trim()) || flexibleSize(v) !== undefined;

/**
 * The CSS of shares and “fill”. It depends on which way the box around lays
 * things out: along a row, “fill” is the width that's left; down a column, the height.
 */
export function flexibleStyle(p: Record<string, unknown>, inRow: boolean): CSSProperties {
  const style: CSSProperties = {};
  const width = flexibleSize(p.width);
  const height = flexibleSize(p.height);
  if (width === 'fill') Object.assign(style, inRow ? { flex: '1 1 0' } : { width: '100%' }, { minWidth: 0 });
  else if (width) Object.assign(style, { width, minWidth: 0 }, inRow ? { flex: '0 1 auto' } : {});
  if (height === 'fill') Object.assign(style, inRow ? { alignSelf: 'stretch' } : { flex: '1 0 auto' });
  else if (height) style.height = height;
  return style;
}

/** A size in pixels, or undefined when it's left empty (automatic). */
function px(v: unknown, zeroIsAuto: boolean): number | undefined {
  if (v === '' || v === null || v === undefined || flexibleSize(v)) return undefined;
  const n = toNumber(v);
  if (n < 0 || (zeroIsAuto && n === 0)) return undefined;
  return n;
}

/**
 * The size, spacing and look settings every element shares, as CSS. Empty
 * settings are left out, so the element keeps its usual look. The screen
 * itself only takes a font: its size and spacing come from the device frame.
 */
export function elementStyle(
  p: Record<string, unknown>,
  isRoot = false,
  /** Shares and “fill”: inside a row, down a column, or ('wrapped') filling a wrapper that has them. */
  place: 'row' | 'column' | 'wrapped' = 'column',
): CSSProperties {
  const style: CSSProperties = {};
  const font = FONTS[toText(p.font)];
  if (font) style.fontFamily = font;
  if (isRoot) return style;
  const width = px(p.width, true);
  const height = px(p.height, true);
  const margin = px(p.margin, false);
  const radius = px(p.radius, false);
  const shadow = SHADOWS[toText(p.shadow)];
  if (width !== undefined) {
    style.width = width;
    // A fixed width doesn't stretch or shrink in a row.
    style.flex = 'none';
  }
  if (height !== undefined) style.height = height;
  if (margin !== undefined) style.margin = margin;
  if (radius !== undefined) style.borderRadius = radius;
  if (shadow) style.boxShadow = shadow;
  // Colours a *Set style* block can put on any element.
  if (toText(p.color)) style.color = toText(p.color);
  if (toText(p.background)) style.background = toText(p.background);
  if (place !== 'wrapped') Object.assign(style, flexibleStyle(p, place === 'row'));
  else {
    if (flexibleSize(p.width)) Object.assign(style, { width: '100%', minWidth: 0 });
    if (flexibleSize(p.height)) Object.assign(style, { flex: '1 0 auto' });
  }
  return style;
}

/** True when the element has a width set, so it shouldn't fill a row. */
export const hasFixedWidth = (p: Record<string, unknown>) => px(p.width, true) !== undefined;
