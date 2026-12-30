// On a phone the side panels don't fit beside the work, so they slide over it
// from a bar along the bottom (UX-19). Wider windows never see the bar.

import { useEffect, useState } from 'react';
import { useProjectStore } from '../model/projectStore';

export type Drawer = 'left' | 'right' | null;

/** Which panel is out. Picking something, or changing tab, puts it away. */
export function useDrawer() {
  const [drawer, setDrawer] = useState<Drawer>(null);
  useEffect(
    () =>
      useProjectStore.subscribe((s, prev) => {
        if (s.tab !== prev.tab || (s.selection !== prev.selection && s.selection)) setDrawer(null);
      }),
    [],
  );
  return [drawer, setDrawer] as const;
}

const LEFT = { design: '＋ Add', logic: '＋ Blocks', data: '▦ Tables' };

export function PhoneBar({ drawer, onPick }: { drawer: Drawer; onPick: (d: Drawer) => void }) {
  const tab = useProjectStore((s) => s.tab);
  const button = (side: 'left' | 'right', words: string) => (
    <button type="button" className="btn" aria-pressed={drawer === side} onClick={() => onPick(drawer === side ? null : side)}>
      {words}
    </button>
  );
  return (
    <>
      {drawer && <button type="button" className="drawer-scrim" aria-label="Close panel" onClick={() => onPick(null)} />}
      <nav className="phone-bar" aria-label="Panels">
        {button('left', LEFT[tab])}
        {tab !== 'data' && button('right', '⚙ Settings')}
      </nav>
    </>
  );
}
