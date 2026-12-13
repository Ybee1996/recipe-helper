"use client";

import { useEffect, useRef, useState } from "react";

/** Stay expanded near the top of the page, as iOS does. */
const MINIMIZE_AFTER_PX = 80;
/** Scroll this far in one direction before changing state, to ignore jitter. */
const DIRECTION_PX = 24;
/** A larger jump in one frame is a programmatic scrollTo, not a gesture. */
const JUMP_PX = 400;
/** After a sheet closes, its scroll restore isn't the person scrolling. */
const SETTLE_MS = 350;

function scrollY(): number {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  // Clamp away iOS rubber-banding past either end.
  return Math.min(Math.max(window.scrollY, 0), Math.max(max, 0));
}

/**
 * iOS 26 tab bar "minimize on scroll down": collapse while the person scrolls
 * down through content; expand again when they scroll up, reach the top, or
 * change page. Paused while `enabled` is false (a sheet is open).
 */
export function useMinimizeOnScroll(enabled: boolean, resetKey: string) {
  const [minimized, setMinimized] = useState(false);
  const enabledRef = useRef(enabled);
  const settleUntil = useRef(0);

  useEffect(() => {
    enabledRef.current = enabled;
    if (enabled) settleUntil.current = performance.now() + SETTLE_MS;
  }, [enabled]);

  useEffect(() => {
    setMinimized(false);
  }, [resetKey]);

  useEffect(() => {
    let lastY = scrollY();
    let anchorY = lastY;
    let dir = 0;
    let frame = 0;

    const update = () => {
      frame = 0;
      const y = scrollY();
      const delta = y - lastY;
      lastY = y;

      if (
        !enabledRef.current ||
        performance.now() < settleUntil.current ||
        Math.abs(delta) > JUMP_PX
      ) {
        anchorY = y;
        dir = 0;
        return;
      }
      if (y <= MINIMIZE_AFTER_PX) {
        anchorY = y;
        setMinimized(false);
        return;
      }
      const d = Math.sign(delta);
      if (d === 0) return;
      if (d !== dir) {
        dir = d;
        anchorY = y - delta;
      }
      if (Math.abs(y - anchorY) >= DIRECTION_PX) setMinimized(dir > 0);
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return [minimized, setMinimized] as const;
}

const TEXT_ENTRY =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="file"]):not([type="color"]):not([type="image"]), textarea, select, [contenteditable=""], [contenteditable="true"]';

/**
 * True while a touch device is typing into a field. The on-screen keyboard
 * covers a native tab bar; on the web a fixed bar can instead ride up above
 * the keyboard and eat the space, so hide it.
 */
export function useTextEntryActive() {
  const [active, setActive] = useState(false);

  useEffect(() => {
    const coarse = window.matchMedia("(pointer: coarse)");
    let frame = 0;
    const read = () => {
      frame = 0;
      const el = document.activeElement;
      setActive(
        coarse.matches && el instanceof HTMLElement && el.matches(TEXT_ENTRY),
      );
    };
    // Wait a frame on blur, so moving between fields doesn't flash the bar.
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };

    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    return () => {
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return active;
}
