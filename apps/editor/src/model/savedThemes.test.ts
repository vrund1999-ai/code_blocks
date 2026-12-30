import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_SAVED_THEMES, readThemes, removeTheme, saveTheme, useSavedThemes } from './savedThemes';
import { DEFAULT_THEME } from './theme';

const names = () => useSavedThemes.getState().themes.map((t) => t.name);

// The tests run in Node, which has no localStorage.
beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  });
  useSavedThemes.setState({ themes: [] });
});

describe('saved themes', () => {
  it('saves the whole theme, and replaces one of the same name', () => {
    expect(saveTheme(' Mine ', { accent: '#ff0000' })).toBe(true);
    expect(useSavedThemes.getState().themes).toEqual([{ name: 'Mine', theme: { ...DEFAULT_THEME, accent: '#ff0000' } }]);
    saveTheme('mine', { accent: '#00ff00' });
    expect(names()).toEqual(['mine']);
  });

  it('removes one, and refuses blank names and too many', () => {
    expect(saveTheme('  ', {})).toBe(false);
    for (let i = 0; i < MAX_SAVED_THEMES; i++) saveTheme(`t${i}`, {});
    expect(saveTheme('one more', {})).toBe(false);
    removeTheme('t0');
    expect(names()).toHaveLength(MAX_SAVED_THEMES - 1);
  });

  it('ignores what it can’t read', () => {
    expect(readThemes('not json')).toEqual([]);
    expect(readThemes('{"name":"x"}')).toEqual([]);
    expect(readThemes('[null,{"name":"bad","theme":5}]')).toEqual([]);
  });
});
