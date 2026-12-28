// The starting values of list items and record fields. They have no declared
// type: a value's kind is what it's stored as, so a number is saved as a
// number and not as the text typed for it.

import { toBool, toText } from '@code-blocks/engine/convert';

export type ValueKind = 'text' | 'number' | 'boolean';

export const kindOf = (v: unknown): ValueKind => (typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : 'text');

/** The kind all the items share; text when they differ; null for an empty list. */
export function listKind(items: unknown[]): ValueKind | null {
  if (items.length === 0) return null;
  const first = kindOf(items[0]);
  return items.every((v) => kindOf(v) === first) ? first : 'text';
}

const BOOLEANS = ['yes', 'no', 'true', 'false', '1', '0'];

/** Why `text` isn't a value of the kind, or null when it is. */
export function valueProblem(kind: ValueKind, text: string): string | null {
  const t = text.trim();
  if (kind === 'number' && (t === '' || !Number.isFinite(Number(t)))) return t === '' ? null : `“${t}” isn’t a number, so it counts as 0.`;
  if (kind === 'boolean' && t !== '' && !BOOLEANS.includes(t.toLowerCase())) return `“${t}” isn’t yes or no, so it counts as yes.`;
  return null;
}

/** What's stored for `text`. */
export function parseValue(kind: ValueKind, text: string): string | number | boolean {
  if (kind === 'boolean') return toBool(text);
  if (kind === 'number') {
    const n = Number(text.trim());
    return Number.isFinite(n) ? n : 0;
  }
  return text;
}

/** How a stored value is typed. */
export const formatValue = (v: unknown) => (typeof v === 'boolean' ? (v ? 'yes' : 'no') : toText(v));

/** The value as another kind, when the person changes it. */
export const asKind = (kind: ValueKind, v: unknown) => parseValue(kind, formatValue(v));

/** One item per line; lines with nothing on them are left out. */
export const parseLines = (kind: ValueKind, text: string) =>
  text
    .split('\n')
    .filter((l) => (kind === 'text' ? l !== '' : l.trim() !== ''))
    .map((l) => parseValue(kind, l));

export const formatLines = (items: unknown[]) => items.map(formatValue).join('\n');
