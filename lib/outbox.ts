"use client";

/**
 * Offline-first action queue. Every change to the dose log is saved on the
 * phone (IndexedDB) first, then sent to /api/actions. If there's no
 * connection it stays queued and is sent later (on app open, when the phone
 * comes back online, or by the service worker on the next push). The server
 * ignores replays, so sending twice is harmless.
 *
 * The service worker (public/sw.js) uses the same database and store names.
 */
const DB = "meds";
const STORE = "outbox";

export type OutboxAction = { id: string; kind: string } & Record<string, unknown>;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
  });
}

export function newActionId(): string {
  return crypto.randomUUID();
}

export async function pendingActions(): Promise<OutboxAction[]> {
  return withStore("readonly", (s) => s.getAll() as IDBRequest<OutboxAction[]>);
}

async function remove(id: string) {
  await withStore("readwrite", (s) => s.delete(id));
}

type SendResult = { done: boolean; message?: string; ok?: boolean };

/** Send one action. done=true means it's settled (applied, replayed, or rejected for good). */
async function send(a: OutboxAction): Promise<SendResult> {
  try {
    const res = await fetch("/api/actions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(a),
    });
    // 401 = signed out: keep it until they sign back in. 5xx: retry later.
    if (res.status === 401 || res.status >= 500) return { done: false };
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
    return { done: true, ok: body.ok, message: body.message };
  } catch {
    return { done: false }; // offline
  }
}

let flushing: Promise<number> | null = null;

/** Send everything queued, oldest first. Returns how many are still waiting. */
export function flushOutbox(): Promise<number> {
  if (flushing) return flushing;
  flushing = (async () => {
    try {
      const all = (await pendingActions()).sort(
        (a, b) => Number(a.queuedAt ?? 0) - Number(b.queuedAt ?? 0),
      );
      let left = all.length;
      for (const a of all) {
        const r = await send(a);
        if (!r.done) break;
        await remove(a.id);
        left--;
      }
      return left;
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

/**
 * Save an action locally, then try to send it right away. `sent` is false when
 * it stayed in the queue (offline); it will be sent later.
 */
export async function submitAction(
  action: Omit<OutboxAction, "id"> & { kind: string },
): Promise<{ sent: boolean; ok?: boolean; message?: string }> {
  const a = { ...action, id: newActionId(), queuedAt: Date.now() } as OutboxAction;
  await withStore("readwrite", (s) => s.put(a));
  // Earlier queued actions go first so the log stays in order.
  const earlier = (await pendingActions()).filter((x) => x.id !== a.id);
  if (earlier.length) await flushOutbox();
  const r = await send(a);
  if (r.done) {
    await remove(a.id);
    return { sent: true, ok: r.ok, message: r.message };
  }
  return { sent: false };
}
