import { describe, expect, it } from 'vitest';
import { elementStyle, flexibleSize, flexibleStyle, isSize } from './style';

describe('shares and fill', () => {
  it('reads them, and nothing else', () => {
    expect(flexibleSize(' Fill ')).toBe('fill');
    expect(flexibleSize('50 %')).toBe('50%');
    for (const v of ['', 120, '120', '0%', 'half', '50px']) expect(flexibleSize(v)).toBeUndefined();
    for (const v of ['', 12, '1.5', '30%', 'fill']) expect(isSize(v)).toBe(true);
    for (const v of ['fi', '50px', '-3']) expect(isSize(v)).toBe(false);
  });

  it('fills what is left along a row, and the width down a column', () => {
    expect(flexibleStyle({ width: 'fill' }, true)).toEqual({ flex: '1 1 0', minWidth: 0 });
    expect(flexibleStyle({ width: 'fill' }, false)).toEqual({ width: '100%', minWidth: 0 });
    expect(flexibleStyle({ height: 'fill' }, false)).toEqual({ flex: '1 0 auto' });
    expect(flexibleStyle({ height: 'fill' }, true)).toEqual({ alignSelf: 'stretch' });
  });

  it('fills the wrapper in the designer, which takes the share', () => {
    expect(elementStyle({ width: '50%' }, false, 'wrapped')).toEqual({ width: '100%', minWidth: 0 });
    expect(elementStyle({ width: '50%' }, false, 'column')).toEqual({ width: '50%', minWidth: 0 });
    expect(elementStyle({ width: '80', color: '#f00' })).toEqual({ width: 80, flex: 'none', color: '#f00' });
  });
});
