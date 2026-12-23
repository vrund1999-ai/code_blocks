// The right-click menu: one at a time, for whatever was clicked.

import { create } from 'zustand';

export interface MenuItem {
  label: string;
  /** The keyboard shortcut, shown beside the label. */
  keys?: string;
  disabled?: boolean;
  danger?: boolean;
  /** Draws a line above the item. */
  separated?: boolean;
  run(): void;
}

export interface MenuRequest {
  /** Where to open, in window pixels. */
  x: number;
  y: number;
  /** What the menu is for, such as “Actions for Button 1”. */
  label: string;
  items: MenuItem[];
  /** Gets the focus back when the menu closes. */
  opener: HTMLElement | null;
}

export const useContextMenu = create<{ menu: MenuRequest | null }>(() => ({ menu: null }));

export function openContextMenu(menu: Omit<MenuRequest, 'opener'>) {
  const opener = useContextMenu.getState().menu?.opener ?? (document.activeElement as HTMLElement | null);
  useContextMenu.setState({ menu: { ...menu, opener } });
}

export const closeContextMenu = () => useContextMenu.setState({ menu: null });

/** Text fields keep the browser's own menu, to copy and paste text. */
export const wantsBrowserMenu = (target: EventTarget | null) =>
  target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"]') !== null;

/** Shift+F10 or the Menu key: the keyboard's right-click. */
export const isMenuKey = (e: { key: string; shiftKey: boolean }) =>
  e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10');
