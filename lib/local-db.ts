/**
 * Household data kept on this phone (IndexedDB) so it can be read offline.
 * The server stays the source of truth: anything here may be stale or missing,
 * and every call fails quietly.
 */
const DB_NAME = "recipe-box";
const STORE = "cache";

export type LocalKey = "recipes" | "calendar" | "categories" | "prices";

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => {
      // iOS can drop the connection while the app is in the background.
      request.result.onclose = () => {
        opening = null;
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}

async function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Unavailable or full: the app still works online.
    return undefined;
  }
}

export async function readLocal(key: LocalKey): Promise<unknown> {
  return run("readonly", (store) => store.get(key) as IDBRequest<unknown>);
}

export async function writeLocal(key: LocalKey, value: unknown): Promise<void> {
  await run("readwrite", (store) => store.put(value, key));
}

export async function clearLocalDb(): Promise<void> {
  await run("readwrite", (store) => store.clear());
}
