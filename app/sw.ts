/// <reference lib="webworker" />
import { Serwist, type PrecacheEntry, type SerwistGlobalConfig } from "serwist";
import { PHOTO_CACHE, pointerUrl } from "@/lib/photo-cache";

/**
 * Service worker: lets the app open without a connection.
 *
 * The build's scripts, styles, fonts and the /offline page are saved up front.
 * Pages come from the network when it answers in time, otherwise from the
 * saved /offline page. Photos come from lib/photo-cache.ts. API calls are never touched here: lib/local-db.ts and
 * lib/op-queue.ts look after the data.
 */
declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}
declare const self: ServiceWorkerGlobalScope;

/** With one bar of signal, showing the saved copy beats waiting. */
const NETWORK_TIMEOUT_MS = 4000;
/** After a failure, go straight to the saved copy for a little while. */
const ASSUME_OFFLINE_MS = 10_000;

let lastFailure = 0;

async function fromNetwork(request: Request): Promise<Response> {
  if (!navigator.onLine || Date.now() - lastFailure < ASSUME_OFFLINE_MS) {
    throw new Error("offline");
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      fetch(request),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), NETWORK_TIMEOUT_MS);
      }),
    ]);
    if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
    return response;
  } catch (error) {
    lastFailure = Date.now();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Saved photo first; for full-size ones, the lighter copy if offline. */
async function photo(request: Request): Promise<Response> {
  const cache = await caches.open(PHOTO_CACHE);
  const saved = await cache.match(request.url);
  if (saved) return saved;
  const pointer = await cache.match(pointerUrl(request.url));
  if (!pointer) return fetch(request);
  try {
    return await fromNetwork(request);
  } catch {
    return (await cache.match(await pointer.text())) ?? Response.error();
  }
}

const serwist: Serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  precacheOptions: {
    cleanupOutdatedCaches: true,
    // Vercel adds ?dpl=<deployment> to script and style addresses; without
    // this the saved files are never matched and nothing loads offline.
    ignoreURLParametersMatching: [/^dpl$/],
  },
  skipWaiting: true,
  clientsClaim: true,
  runtimeCaching: [
    {
      matcher: ({ request, sameOrigin }) => !sameOrigin && request.destination === "image",
      handler: ({ request }) => photo(request),
    },
    {
      matcher: ({ request, sameOrigin, url }) =>
        sameOrigin &&
        request.mode === "navigate" &&
        url.pathname !== "/login" &&
        !url.pathname.startsWith("/api/"),
      handler: async ({ request }) => {
        try {
          return await fromNetwork(request);
        } catch {
          return (await serwist.matchPrecache("/offline")) ?? Response.error();
        }
      },
    },
    {
      // Next.js fetching the next page. On an error it loads the address
      // normally instead, which the rule above answers.
      matcher: ({ request, sameOrigin, url }) =>
        sameOrigin && request.headers.has("RSC") && !url.pathname.startsWith("/api/"),
      handler: async ({ request }) => {
        try {
          return await fromNetwork(request);
        } catch {
          return Response.error();
        }
      },
    },
  ],
});

self.addEventListener("message", (event) => {
  if (event.data === "online") lastFailure = 0;
});

serwist.addEventListeners();
