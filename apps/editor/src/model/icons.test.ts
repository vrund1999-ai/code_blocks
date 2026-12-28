import { describe, expect, it } from 'vitest';
import { ELEMENT_DEFS } from './elements';
import { findIcon, ICONS } from './icons';

describe('icons', () => {
  it('finds an icon by name, however it is typed', () => {
    expect(findIcon(' Star ')).toBe(ICONS.star);
    expect(findIcon('🚀')).toBeUndefined();
    expect(findIcon('toString')).toBeUndefined();
  });

  it('offers every icon in the settings, and starts with one of them', () => {
    const field = ELEMENT_DEFS.icon.fields.find((f) => f.key === 'icon')!;
    expect(field.options!.map((o) => o.value)).toEqual(Object.keys(ICONS));
    expect(findIcon(String(ELEMENT_DEFS.icon.defaults.icon))).toBeDefined();
  });
});
