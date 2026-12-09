import { describe, expect, it } from 'vitest';
import { cameraZoomCopy } from './cameraZoomCopy';

describe('BF-408 confirmed zoom presentation', () => {
  it.each([
    [0.5, '0,5×', 'в 0,5 раза'],
    [1, '1×', 'в 1 раз'],
    [1.35, '1,35×', 'в 1,35 раза'],
    [2, '2×', 'в 2 раза'],
    [4, '4×', 'в 4 раза'],
    [5, '5×', 'в 5 раз'],
    [11, '11×', 'в 11 раз'],
    [21, '21×', 'в 21 раз'],
    [24, '24×', 'в 24 раза'],
    [111, '111×', 'в 111 раз'],
    [1.0000000000000002, '1,0000000000000002×', 'в 1,0000000000000002 раза'],
  ] as const)('formats Russian zoom %s without changing its value', (n, text, spoken) => {
    expect(cameraZoomCopy(n)).toEqual({ text, spoken });
    expect(Number(text.slice(0, -1).replace(',', '.'))).toBe(n);
  });

  it.each([0.5, 1, 1.35, 2, 5, 1e-7, Number.MIN_VALUE, Number.MAX_VALUE])(
    'keeps the same number in both language variants: %s', n => {
      const ru = cameraZoomCopy(n, 'ru'), en = cameraZoomCopy(n, 'en');
      expect(Number(ru.text.slice(0, -1).replace(',', '.'))).toBe(n);
      expect(Number(en.text.slice(0, -1))).toBe(n);
    },
  );

  it('uses the English singular and plural forms', () => {
    expect(cameraZoomCopy(1, 'en')).toEqual({ text: '1×', spoken: '1 time' });
    expect(cameraZoomCopy(1.35, 'en')).toEqual({ text: '1.35×', spoken: '1.35 times' });
  });

  it.each([0, -1, NaN, Infinity, -Infinity])('does not present an invalid zoom %s as a reading', n => {
    expect(cameraZoomCopy(n)).toEqual({ text: '—', spoken: 'Масштаб не подтверждён' });
    expect(cameraZoomCopy(n, 'en')).toEqual({ text: '—', spoken: 'Zoom unavailable' });
  });
});
