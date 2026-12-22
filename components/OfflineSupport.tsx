"use client";

import { useEffect } from "react";
import { savePhotos } from "@/lib/photo-cache";
import { useRecipes, useRecipeSync } from "@/lib/use-recipes";

/** Keeps the recipes and their photos in sync and installs the service worker (app/sw.ts). */
export function OfflineSupport() {
  useRecipeSync();
  const { recipes } = useRecipes();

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
