/**
 * Changes waiting to reach the server, kept in localStorage so they survive
 * the app being closed while offline. Sent one at a time, oldest first; an op
 * only leaves the queue once the server has taken it (or refused it for good).
 */

/** The server answered, but not with success. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** Weak signal can leave a request hanging; give up so the queue can retry. */
export const OP_TIMEOUT_MS = 15_000;

export function opTimeout(): AbortSignal | undefined {
  return typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(OP_TIMEOUT_MS)
    : undefined;
}

type QueuedOp<Op> = {
  id: string;
  op: Op;
  /** Server errors (5xx) so far, and when the first one happened. */
  failures?: number;
  failingSince?: number;
};

/** The op itself is invalid: sending it again can never work. */
const REFUSED = new Set([400, 413, 422]);
/**
 * An op the server keeps crashing on must not block everything behind it for
 * ever, but an ordinary outage must not lose changes either.
 */
const GIVE_UP_AFTER_FAILURES = 20;
const GIVE_UP_AFTER_MS = 24 * 60 * 60 * 1000;

type QueueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type OpQueueOptions<Op, Result> = {
  storageKey: string;
  send: (op: Op) => Promise<Result>;
  /** Everything is sent; `result` is the server's answer to the last op. */
  onDrained: (result: Result) => void;
  /** `newer` makes `older` pointless, so only the newer one is sent. */
  replaces?: (newer: Op, older: Op) => boolean;
  /** The number of waiting changes may have changed. */
  onSize?: (size: number) => void;
  /** A change was given up on; the server will never have it. */
  onRefused?: (op: Op) => void;
  storage?: () => QueueStorage;
  now?: () => number;
};

function isQueuedOp(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const { id, op } = value as { id?: unknown; op?: unknown };
  return typeof id === "string" && Boolean(op) && typeof op === "object";
}

/** How many changes are waiting under `storageKey`. */
export function countQueued(storageKey: string): number {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isQueuedOp).length : 0;
  } catch {
    return 0;
  }
}

let nextId = 0;

export class OpQueue<Op, Result> {
  /** Goes up with every enqueue, to spot responses that are already stale. */
  version = 0;
  /** Used in place of storage when that is unavailable (private mode, quota). */
  private memory: QueuedOp<Op>[] | null = null;
  private running: Promise<void> | null = null;
  private again = false;

  constructor(private readonly options: OpQueueOptions<Op, Result>) {}

  /** Ops not yet accepted by the server, oldest first. */
  pending(): Op[] {
    return this.read().map((entry) => entry.op);
  }

  get size(): number {
    return this.read().length;
  }

  enqueue(op: Op): void {
    this.version++;
    const id = `${this.now().toString(36)}-${nextId++}-${Math.random().toString(36).slice(2)}`;
    const kept = this.read().filter((entry) => !this.options.replaces?.(op, entry.op));
    this.write([...kept, { id, op }]);
    void this.flush();
  }

  /** Send what is waiting. Never rejects; check `size` to see what is left. */
  flush(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run();
    return this.running;
  }

  private async run(): Promise<void> {
    try {
      do {
        this.again = false;
        await this.withLock(() => this.drain());
      } while (this.again);
    } finally {
      this.running = null;
    }
  }

  /** Tabs share the stored queue; only one may send at a time. */
  private async withLock(work: () => Promise<void>): Promise<void> {
    // Absent on plain http (e.g. a dev server opened over Wi-Fi).
    const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
    if (!locks) return work();
    await locks.request(this.options.storageKey, work);
  }

  private async drain(): Promise<void> {
    let last: { result: Result } | null = null;
    for (let head = this.read()[0]; head; head = this.read()[0]) {
      try {
        last = { result: await this.options.send(head.op) };
      } catch (error) {
        if (!this.shouldDrop(head, error)) return;
        console.warn("Dropped a change the server would not accept", head.op, error);
        this.options.onRefused?.(head.op);
        last = null;
      }
      const { id } = head;
      this.write(this.read().filter((entry) => entry.id !== id));
    }
    if (last) this.options.onDrained(last.result);
  }

  private shouldDrop(entry: QueuedOp<Op>, error: unknown): boolean {
    // Offline, timed out or signed out (401): keep it and try again later.
    if (!(error instanceof HttpError)) return false;
    if (REFUSED.has(error.status)) return true;
    if (error.status < 500) return false;
    const failures = (entry.failures ?? 0) + 1;
    const failingSince = entry.failingSince ?? this.now();
    if (
      failures >= GIVE_UP_AFTER_FAILURES &&
      this.now() - failingSince >= GIVE_UP_AFTER_MS
    ) {
      return true;
    }
    this.write(
      this.read().map((other) =>
        other.id === entry.id ? { ...other, failures, failingSince } : other,
      ),
    );
    return false;
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private storage(): QueueStorage {
    return this.options.storage?.() ?? localStorage;
  }

  private read(): QueuedOp<Op>[] {
    if (this.memory) return this.memory;
    try {
      const raw = this.storage().getItem(this.options.storageKey);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(isQueuedOp) : [];
    } catch {
      return [];
    }
  }

  private write(entries: QueuedOp<Op>[]): void {
    try {
      const storage = this.storage();
      if (entries.length) {
        storage.setItem(this.options.storageKey, JSON.stringify(entries));
      } else {
        storage.removeItem(this.options.storageKey);
      }
      this.memory = null;
    } catch {
      this.memory = entries;
    }
    this.options.onSize?.(entries.length);
  }
}
