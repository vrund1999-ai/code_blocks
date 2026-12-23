import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useProjectStore } from '../model/projectStore';
import { closeContextMenu, useContextMenu, type MenuItem, type MenuRequest } from './contextMenuStore';

/** Closes the menu and puts the focus back where it was. */
function dismiss(menu: MenuRequest) {
  closeContextMenu();
  if (menu.opener?.isConnected) menu.opener.focus({ preventScroll: true });
}

function Menu({ menu }: { menu: MenuRequest }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: menu.x, y: menu.y });

  // Keep the menu inside the window, then start on its first item.
  useLayoutEffect(() => {
    const el = ref.current!;
    const x = Math.max(8, Math.min(menu.x, window.innerWidth - el.offsetWidth - 8));
    const y = Math.max(8, Math.min(menu.y, window.innerHeight - el.offsetHeight - 8));
    setPos({ x, y });
    (el.querySelector<HTMLElement>('button:enabled') ?? el).focus({ preventScroll: true });
  }, [menu]);

  // A click elsewhere, scrolling, resizing or changing tabs closes it.
  useEffect(() => {
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) closeContextMenu();
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('wheel', away, true);
    window.addEventListener('resize', closeContextMenu);
    const unsubscribe = useProjectStore.subscribe((s, prev) => {
      if (s.tab !== prev.tab || s.project.id !== prev.project.id) closeContextMenu();
    });
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('wheel', away, true);
      window.removeEventListener('resize', closeContextMenu);
      unsubscribe();
    };
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    // The editor's shortcuts (Delete, Escape, Ctrl+Z) wait until the menu is closed.
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      dismiss(menu);
      return;
    }
    const items = [...ref.current!.querySelectorAll<HTMLElement>('button:enabled')];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = {
      ArrowDown: items[(i + 1) % items.length],
      ArrowUp: items[(i <= 0 ? items.length : i) - 1],
      Home: items[0],
      End: items[items.length - 1],
    }[e.key];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  const choose = (item: MenuItem) => {
    dismiss(menu);
    item.run();
  };

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      aria-label={menu.label}
      tabIndex={-1}
      style={{ left: pos.x, top: pos.y }}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => e.stopPropagation()}
    >
      {menu.items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          className={['context-item', item.danger && 'danger', item.separated && 'separated'].filter(Boolean).join(' ')}
          disabled={item.disabled}
          tabIndex={-1}
          // The shortcut is described, so the item's name is just what it does.
          aria-label={item.label}
          aria-keyshortcuts={item.keys?.replace('⌘', 'Meta').replace('Ctrl', 'Control')}
          onClick={() => choose(item)}
        >
          <span>{item.label}</span>
          {item.keys && <kbd aria-hidden>{item.keys}</kbd>}
        </button>
      ))}
    </div>
  );
}

export function ContextMenu() {
  const menu = useContextMenu((s) => s.menu);
  return menu ? <Menu menu={menu} /> : null;
}
