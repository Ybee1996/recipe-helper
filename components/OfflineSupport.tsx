"use client";

import { useEffect } from "react";
import { CALENDAR_QUEUE_KEY } from "@/lib/calendar";
import { countQueued } from "@/lib/op-queue";
import { savePhotos } from "@/lib/photo-cache";
import { RECIPE_QUEUE_KEY } from "@/lib/recipe-queue";
import { SHOPPING_QUEUE_KEY } from "@/lib/shopping-list";
import { syncStatus } from "@/lib/sync-status";
import { useRecipes, useRecipeSync } from "@/lib/use-recipes";

const RETRY_MS = 15_000;

/** Keeps the recipes and their photos in sync and installs the service worker (app/sw.ts). */
export function OfflineSupport() {
  useRecipeSync();
  const { recipes } = useRecipes();

  useEffect(() => {
    // Left over from last time, before anything new is queued.
    const countWaiting = () => {
      for (const key of [SHOPPING_QUEUE_KEY, CALENDAR_QUEUE_KEY, RECIPE_QUEUE_KEY]) {
        syncStatus.setQueueSize(key, countQueued(key));
      }
    };
    const onOffline = () => syncStatus.update({ offline: true });
    countWaiting();
    if (!navigator.onLine) onOffline();
    // The phone only says when it loses its network, not when a weak signal
    // comes good, so keep trying. Everything that syncs listens for "online".
    const retry = window.setInterval(() => {
      const { offline, waiting } = syncStatus.getState();
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      if (offline || waiting) window.dispatchEvent(new Event("online"));
    }, RETRY_MS);
    window.addEventListener("offline", onOffline);
    window.addEventListener("storage", countWaiting);
    return () => {
      window.clearInterval(retry);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("storage", countWaiting);
    };
  }, []);

  useEffect(() => {
    if (!recipes) return;
    const save = () => {
      if (document.visibilityState === "visible") void savePhotos(recipes);
    };
    save();
    // Pick up where an interrupted download left off.
    window.addEventListener("online", save);
    document.addEventListener("visibilitychange", save);
    return () => {
      window.removeEventListener("online", save);
      document.removeEventListener("visibilitychange", save);
    };
  }, [recipes]);

  useEffect(() => {
    // Ask the browser not to clear the saved copy when space runs low.
    void navigator.storage?.persist?.().catch(() => {});
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let registration: ServiceWorkerRegistration | undefined;
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((value) => {
        registration = value;
      })
      .catch(() => {
        /* the app still works online */
      });
    // Home Screen apps resume without reloading, so look for updates then.
    function onVisibility() {
      if (document.visibilityState !== "visible") return;
      void registration?.update().catch(() => {});
    }
    // Tell the worker to stop assuming we're offline.
    function onOnline() {
      navigator.serviceWorker.controller?.postMessage("online");
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  return null;
}
