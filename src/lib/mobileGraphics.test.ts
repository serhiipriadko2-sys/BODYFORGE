import { describe, expect, it } from 'vitest';
import { avatarDrawingBuffer, avatarPixelRatio, AVATAR_BUFFER_MAX_EDGE, AVATAR_BUFFER_PIXELS } from './mobileGraphics';

describe('mobile 3D pixel budget', () => {
  it('limits a high-DPI phone to 1x in economy while keeping the existing balanced cap', () => {
    expect(avatarPixelRatio('economy', 3)).toBe(1);
    expect(avatarPixelRatio('balanced', 3)).toBe(1.5);
    expect(avatarPixelRatio(undefined, 3)).toBe(1.5);
  });

  it.each(['economy', 'balanced'])('does not increase a low native pixel ratio in %s', (mode) => {
    expect(avatarPixelRatio(mode, .8)).toBe(.8);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('bounds an invalid ratio %s', (ratio) => {
    expect(avatarPixelRatio('economy', ratio)).toBe(1);
    expect(avatarPixelRatio('balanced', ratio)).toBe(1);
  });
});

describe('absolute avatar framebuffer budget', () => {
  it('preserves ordinary mobile dimensions at high and low native DPI', () => {
    expect(avatarDrawingBuffer('balanced', 3, 390, 844)).toEqual({ ratio: 1.5, width: 585, height: 1266 });
    expect(avatarDrawingBuffer('economy', 3, 390, 844)).toEqual({ ratio: 1, width: 390, height: 844 });
    expect(avatarDrawingBuffer('balanced', .8, 301, 303)).toEqual({ ratio: .8, width: 240, height: 242 });
    expect(avatarDrawingBuffer('balanced', 3, 301, 303)).toEqual({ ratio: 1.5, width: 451, height: 454 });
  });

  it('caps an oversized square in both existing quality tiers', () => {
    const balanced = avatarDrawingBuffer('balanced', 3, 960, 960)!;
    const economy = avatarDrawingBuffer('economy', 3, 960, 960)!;
    expect(balanced.width).toBe(1024);
    expect(balanced.height).toBe(1024);
    expect(economy.width).toBe(724);
    expect(economy.height).toBe(724);
    expect(economy.width * economy.height).toBeLessThan(balanced.width * balanced.height);
    expect(avatarDrawingBuffer(undefined, 3, 960, 960)).toEqual(balanced);
  });

  it('caps elongated layouts even if their area alone would fit', () => {
    expect(avatarDrawingBuffer('balanced', 3, 4000, 100)).toEqual({
      ratio: 2048 / 4000, width: 2048, height: 51,
    });
    expect(avatarDrawingBuffer('balanced', 3, 100, 4000)).toEqual({
      ratio: 2048 / 4000, width: 51, height: 2048,
    });
  });

  it('rejects invalid and unrepresentable layouts without allocating a buffer', () => {
    for (const width of [0, -1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(avatarDrawingBuffer('balanced', 3, width, 300)).toBeNull();
      expect(avatarDrawingBuffer('economy', 3, 300, width)).toBeNull();
    }
    expect(avatarDrawingBuffer('balanced', 3, 1, Number.MAX_SAFE_INTEGER)).toBeNull();
    expect(avatarDrawingBuffer('economy', .01, 2, 2)).toBeNull();
  });

  it('maintains both ceilings and native DPR across a deterministic layout matrix', () => {
    for (const mode of ['balanced', 'economy'] as const) {
      for (const dpr of [.5, 1, 1.25, 1.5, 2, 3, 5, NaN, Infinity]) {
        for (const width of [64, 301, 390, 960, 1920, 4096]) {
          for (const height of [64, 303, 844, 960, 1080, 4096]) {
            const result = avatarDrawingBuffer(mode, dpr, width, height);
            expect(result).not.toBeNull();
            if (!result) throw new Error('valid matrix layout has no buffer');
            expect(result.ratio).toBeLessThanOrEqual(avatarPixelRatio(mode, dpr));
            expect(result.width).toBe(Math.floor(width * result.ratio));
            expect(result.height).toBe(Math.floor(height * result.ratio));
            expect(result.width).toBeGreaterThan(0);
            expect(result.height).toBeGreaterThan(0);
            expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(AVATAR_BUFFER_MAX_EDGE);
            expect(result.width * result.height).toBeLessThanOrEqual(AVATAR_BUFFER_PIXELS[mode]);
          }
        }
      }
    }
  });
});
