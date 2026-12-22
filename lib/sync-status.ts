/**
 * What the app knows about its connection and unsent changes, for the small
 * status line (components/SyncStatus.tsx).
 */
export type SyncState = {
  /** The server can't be reached, whatever the phone says about its signal. */
  offline: boolean;
  /** The server asked for the password again. */
  signedOut: boolean;
  /** Changes waiting to be sent. */
  waiting: number;
  /** Changes the server refused for good. */
  refused: number;
  /** Photos being saved, or null when there's nothing worth showing. */
  photos: { saved: number; total: number } | "done" | null;
};

export const INITIAL_SYNC_STATE: SyncState = {
  offline: false,
  signedOut: false,
  waiting: 0,
  refused: 0,
  photos: null,
};

let state = INITIAL_SYNC_STATE;
const listeners = new Set<() => void>();
const queueSizes = new Map<string, number>();

export const syncStatus = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  update(change: Partial<SyncState>) {
    const keys = Object.keys(change) as (keyof SyncState)[];
    if (keys.every((key) => state[key] === change[key])) return;
    state = { ...state, ...change };
    listeners.forEach((listener) => listener());
  },
  setQueueSize(queue: string, size: number) {
    queueSizes.set(queue, size);
    let waiting = 0;
    for (const n of queueSizes.values()) waiting += n;
    this.update({ waiting });
  },
};

/** fetch() for the app's own API, noting whether the server was reached. */
export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    const response = await fetch(url, init);
    syncStatus.update({ offline: false, signedOut: response.status === 401 });
    return response;
  } catch (error) {
    // No connection, or timed out.
    syncStatus.update({ offline: true });
    throw error;
  }
}

export type SyncMessage = {
  text: string;
  /** Counts that change quickly; not read out by screen readers. */
  detail?: string;
  tone: "warn" | "quiet";
  action?: "sign-in" | "dismiss";
};

/** `slow`: changes have been waiting longer than a normal save takes. */
export function syncMessage(state: SyncState, slow: boolean): SyncMessage | null {
  const { offline, signedOut, waiting, refused, photos } = state;
  const changes = `${waiting} change${waiting === 1 ? "" : "s"}`;
  if (offline) {
    return {
      text: waiting ? `Offline · ${changes} waiting` : "Offline · showing saved recipes",
      tone: "warn",
    };
  }
  if (signedOut) {
    return {
      text: waiting ? `Signed out · ${changes} waiting` : "Signed out · showing saved recipes",
      tone: "warn",
      action: "sign-in",
    };
  }
  if (refused) {
    return {
      text: `${refused} change${refused === 1 ? "" : "s"} couldn’t be saved`,
      tone: "warn",
      action: "dismiss",
    };
  }
  if (waiting && slow) return { text: `${changes} waiting to sync`, tone: "quiet" };
  if (photos === "done") return { text: "Photos saved for offline", tone: "quiet" };
  if (photos) {
    return {
      text: "Saving photos for offline",
      detail: `${photos.saved} of ${photos.total}`,
      tone: "quiet",
    };
  }
  return null;
}
