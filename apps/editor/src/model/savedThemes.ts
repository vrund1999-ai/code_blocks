// Themes of your own, saved in this browser so any project can use them.

import { themeSchema } from '@code-blocks/engine/project';
import { create } from 'zustand';
import { fullTheme, type Theme } from './theme';

export interface SavedTheme {
  name: string;
  theme: Required<Theme>;
}

const KEY = 'cb.themes';
export const MAX_SAVED_THEMES = 12;

/** What was saved, leaving out anything that isn't a theme any more. */
export function readThemes(text: string | null): SavedTheme[] {
  try {
    const raw: unknown = JSON.parse(text ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item: { name?: unknown; theme?: unknown }) => {
      const theme = themeSchema.safeParse(item?.theme);
      return typeof item?.name === 'string' && item.name && theme.success ? [{ name: item.name, theme: fullTheme(theme.data) }] : [];
    });
  } catch {
    return [];
  }
}

const stored = () => (typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY));

export const useSavedThemes = create<{ themes: SavedTheme[] }>()(() => ({ themes: readThemes(stored()) }));

/** False when the browser has no room for it. */
function keep(themes: SavedTheme[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(themes));
  } catch {
    return false;
  }
  useSavedThemes.setState({ themes });
  return true;
}

/** Saves a theme under a name, replacing one that already has it. False when it couldn't be kept. */
export function saveTheme(name: string, theme: Theme | undefined): boolean {
  const entry = { name: name.trim(), theme: fullTheme(theme) };
  // Read afresh, so a theme saved in another tab isn't lost.
  const themes = readThemes(stored());
  const at = themes.findIndex((t) => t.name.toLowerCase() === entry.name.toLowerCase());
  if (!entry.name || (at < 0 && themes.length >= MAX_SAVED_THEMES)) return false;
  return keep(at < 0 ? [...themes, entry] : themes.map((t, i) => (i === at ? entry : t)));
}

export const removeTheme = (name: string) => keep(readThemes(stored()).filter((t) => t.name !== name));
