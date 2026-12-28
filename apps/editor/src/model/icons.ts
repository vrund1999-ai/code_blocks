/**
 * The pictures an Icon element can show, drawn as strokes on a 24×24 square so
 * they take any colour and stay sharp at any size.
 */
export const ICONS: Record<string, { label: string; path: string }> = {
  star: { label: 'Star', path: 'M12 3l2.7 5.8 6.3.7-4.7 4.3 1.300 6.200L12 16.900 6.400 20l1.300-6.200L3 9.500l6.300-.7z' },
  heart: { label: 'Heart', path: 'M12 20S3.500 15 3.500 9a4.500 4.500 0 0 1 8.500-2 4.500 4.500 0 0 1 8.500 2c0 6-8.500 11-8.500 11z' },
  check: { label: 'Tick', path: 'M4 12.500l5 5L20 6.500' },
  cross: { label: 'Cross', path: 'M6 6l12 12M18 6L6 18' },
  plus: { label: 'Plus', path: 'M12 4v16M4 12h16' },
  minus: { label: 'Minus', path: 'M4 12h16' },
  info: { label: 'Information', path: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 11v6M12 7.500v.2' },
  warning: { label: 'Warning', path: 'M12 3.500L22 20H2zM12 10v4.500M12 17.200v.2' },
  question: { label: 'Question', path: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.7.4-1 .9-1 1.700M12 17v.2' },
  home: { label: 'Home', path: 'M3 11l9-7.500 9 7.500M5.500 9.500V20h13V9.500M10 20v-6h4v6' },
  user: { label: 'Person', path: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4.500 20c.8-3.700 3.800-5.500 7.500-5.500s6.700 1.800 7.500 5.500' },
  mail: { label: 'Envelope', path: 'M3 6h18v12H3zM3 7l9 6.500L21 7' },
  phone: { label: 'Phone', path: 'M5 3.500h4l1.500 5-2.500 1.500a13 13 0 0 0 6 6l1.500-2.500 5 1.500v4c0 1-1 1.500-2 1.500C10 20.500 3.500 14 3.500 5.500c0-1 .5-2 1.500-2z' },
  calendar: { label: 'Calendar', path: 'M4 6h16v14H4zM4 10.500h16M8 3.500v4M16 3.500v4' },
  clock: { label: 'Clock', path: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v5l3.500 2' },
  search: { label: 'Magnifying glass', path: 'M10.500 4a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13zM15.500 15.500L20.500 20.500' },
  trash: { label: 'Bin', path: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5' },
  pencil: { label: 'Pencil', path: 'M4 20l1-4.500L16 4.500 19.500 8 8.500 19zM13.500 7l3.500 3.500' },
  bell: { label: 'Bell', path: 'M5 17h14c-1.500-1.500-2-3-2-7a5 5 0 0 0-10 0c0 4-.5 5.500-2 7zM10 20a2 2 0 0 0 4 0' },
  cart: { label: 'Shopping cart', path: 'M3 4h2.500l2.500 11h10l2.500-8H6.500M9.500 18.500v.5M17 18.500v.5' },
  pin: { label: 'Map pin', path: 'M12 21s-7-6.500-7-11.500a7 7 0 0 1 14 0C19 14.500 12 21 12 21zM12 7a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5z' },
  'arrow-left': { label: 'Arrow left', path: 'M20 12H4M10 6l-6 6 6 6' },
  'arrow-right': { label: 'Arrow right', path: 'M4 12h16M14 6l6 6-6 6' },
  'arrow-up': { label: 'Arrow up', path: 'M12 20V4M6 10l6-6 6 6' },
  'arrow-down': { label: 'Arrow down', path: 'M12 4v16M6 14l6 6 6-6' },
};

/** The icon a name stands for, ignoring case and spaces around it. */
export const findIcon = (name: string) => {
  const key = name.trim().toLowerCase();
  return Object.hasOwn(ICONS, key) ? ICONS[key] : undefined;
};
