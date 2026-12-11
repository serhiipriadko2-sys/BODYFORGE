/** A user-controlled rendering budget. Browser UA strings do not reliably
 * identify a phone model; camera quality and exercise thresholds are separate. */
export type GraphicsMode = 'balanced' | 'economy';
export const GRAPHICS_CHANGE_EVENT = 'bodyforge:graphics-change';
export const isGraphicsMode = (value: unknown): value is GraphicsMode =>
  value === 'balanced' || value === 'economy';

export function avatarPixelRatio(mode: unknown, devicePixelRatio: number): number {
  const ratio = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(ratio, mode === 'economy' ? 1 : 1.5);
}

/** Conservative per-avatar drawing-buffer ceilings, not total GPU memory or
 * a claim about a particular phone. Keep the existing quality tiers and
 * never raise the native DPR. Revisit these ceilings with device QA. */
export const AVATAR_BUFFER_PIXELS = Object.freeze({ balanced: 1024 * 1024, economy: 512 * 1024 });
export const AVATAR_BUFFER_MAX_EDGE = 2048;

export interface AvatarDrawingBuffer {
  ratio: number;
  width: number;
  height: number;
}

/** Logical CSS dimensions stay independent of the physical pixel allocation.
 * Three.js floors both physical axes. Return no allocation for an invalid
 * or degenerate layout rather than requesting a zero-sized/oversized buffer. */
export function avatarDrawingBuffer(
  mode: unknown, devicePixelRatio: number, logicalWidth: number, logicalHeight: number,
): AvatarDrawingBuffer | null {
  if (!Number.isSafeInteger(logicalWidth) || !Number.isSafeInteger(logicalHeight) ||
      logicalWidth < 1 || logicalHeight < 1) return null;
  const maxPixels = AVATAR_BUFFER_PIXELS[mode === 'economy' ? 'economy' : 'balanced'];
  const ratio = Math.min(
    avatarPixelRatio(mode, devicePixelRatio),
    Math.sqrt(maxPixels / logicalWidth / logicalHeight),
    AVATAR_BUFFER_MAX_EDGE / Math.max(logicalWidth, logicalHeight),
  );
  const width = Math.floor(logicalWidth * ratio);
  const height = Math.floor(logicalHeight * ratio);
  if (!Number.isFinite(ratio) || ratio <= 0 || !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) || width < 1 || height < 1 ||
      width > AVATAR_BUFFER_MAX_EDGE || height > AVATAR_BUFFER_MAX_EDGE ||
      width * height > maxPixels) return null;
  return { ratio, width, height };
}
