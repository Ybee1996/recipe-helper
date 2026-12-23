"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

/** Marks the saved page that stands in for any address (OfflineShell). */
export const OFFLINE_SHELL_ATTR = "data-offline-shell";

const subscribe = () => () => {};

/**
 * usePathname() for markup that depends on the address. The offline page's
 * HTML was built for /offline but is shown at other addresses; React needs the
 * first render to match that HTML, or it leaves the old attributes in place.
 */
export function usePagePath(): string {
  const pathname = usePathname();
  return useSyncExternalStore(
    subscribe,
    () => pathname,
    () =>
      typeof document !== "undefined" &&
      document.querySelector(`[${OFFLINE_SHELL_ATTR}]`)
        ? "/offline"
        : pathname,
  );
}
