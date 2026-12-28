import { describe, expect, it } from 'vitest';
import { asKind, formatLines, listKind, parseLines, parseValue, valueProblem } from './typedValues';

describe('typed starting values', () => {
  it('reads a list’s kind from its items', () => {
    expect(listKind([1, 2])).toBe('number');
    expect(listKind([true])).toBe('boolean');
    expect(listKind(['1'])).toBe('text');
    expect(listKind([1, 'two'])).toBe('text');
    expect(listKind([])).toBeNull();
  });

  it('stores what’s typed as its kind', () => {
    expect(parseValue('number', ' 2.5 ')).toBe(2.5);
    expect(parseValue('number', 'two')).toBe(0);
    expect(parseValue('boolean', 'No')).toBe(false);
    expect(parseValue('text', '007')).toBe('007');
    expect(parseLines('number', '1\n\n-2\n')).toEqual([1, -2]);
    expect(parseLines('text', 'a\n\nb\n')).toEqual(['a', 'b']);
  });

  it('writes values back the way they’re typed, also as another kind', () => {
    expect(formatLines([true, false])).toBe('yes\nno');
    expect(asKind('number', '12')).toBe(12);
    expect(asKind('boolean', 0)).toBe(false);
    expect(asKind('text', 3)).toBe('3');
  });

  it('says when something isn’t of its kind', () => {
    expect(valueProblem('number', '12')).toBeNull();
    expect(valueProblem('number', '')).toBeNull();
    expect(valueProblem('number', '12 kg')).toContain('isn’t a number');
    expect(valueProblem('boolean', 'maybe')).toContain('isn’t yes or no');
    expect(valueProblem('text', 'anything')).toBeNull();
  });
});
