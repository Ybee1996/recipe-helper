import type { ImageFocus } from "./types";

export const CENTRE_FOCUS: ImageFocus = { x: 50, y: 50 };

function percent(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < 0 || value > 100) return null;
  return Math.round(value * 10) / 10;
}

/** A valid focus point, or null for anything else. */
export function parseImageFocus(value: unknown): ImageFocus | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as { x?: unknown; y?: unknown };
  const x = percent(raw.x);
  const y = percent(raw.y);
  if (x == null || y == null) return null;
  return { x, y };
}

export function clampFocus(x: number, y: number): ImageFocus {
  const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)) * 10) / 10;
  return { x: clamp(x), y: clamp(y) };
}

/** CSS `object-position` for a focus point. */
export function focusPosition(focus: ImageFocus | null | undefined): string | undefined {
  return focus ? `${focus.x}% ${focus.y}%` : undefined;
}
