/**
 * On-device storage (IndexedDB). Nothing here leaves the device.
 * When a PIN is set, every value is sealed with AES-GCM before it is written.
 */
import { isSealed, open, seal, type LockRecord } from "./crypto";

const DB_NAME = "dr-makgenes-notes";
const DB_VERSION = 1;

export type StoreName = "kv" | "consultations" | "memory" | "phrases" | "audio";
const STORES: StoreName[] = [
  "kv",
  "consultations",
  "memory",
  "phrases",
  "audio",
];

let dbPromise: Promise<IDBDatabase> | null = null;
let activeKey: CryptoKey | null = null;

export function setActiveKey(key: CryptoKey | null) {
  activeKey = key;
}

function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        for (const s of STORES)
          if (!req.result.objectStoreNames.contains(s))
            req.result.createObjectStore(s);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(
  store: StoreName,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(store, mode);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => resolve(req.result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

async function encode(value: unknown): Promise<unknown> {
  return activeKey ? seal(activeKey, value) : value;
}

async function decode<T>(raw: unknown): Promise<T> {
  if (isSealed(raw)) {
    if (!activeKey) throw new Error("locked");
    return open<T>(activeKey, raw);
  }
  return raw as T;
}

/**
 * Every write goes through one queue, so a save can never interleave with
 * re-encryption (a record sealed under the old key, or left in the clear).
 */
let writeQueue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(fn, fn);
  writeQueue = run.catch(() => undefined);
  return run;
}

async function putNow(
  store: StoreName,
  key: string,
  value: unknown,
): Promise<void> {
  const v = await encode(value);
  await tx(store, "readwrite", (s) => s.put(v, key));
}

export function put(
  store: StoreName,
  key: string,
  value: unknown,
): Promise<void> {
  return serial(() => putNow(store, key, value));
}

export async function get<T>(
  store: StoreName,
  key: string,
): Promise<T | undefined> {
  const raw = await tx(store, "readonly", (s) => s.get(key));
  return raw === undefined ? undefined : decode<T>(raw);
}

export function del(store: StoreName, key: string): Promise<void> {
  return serial(async () => {
    await tx(store, "readwrite", (s) => s.delete(key));
  });
}

export async function all<T>(store: StoreName): Promise<T[]> {
  const raws = await tx(store, "readonly", (s) => s.getAll());
  return Promise.all(raws.map((r) => decode<T>(r)));
}

export async function entries<T>(store: StoreName): Promise<[string, T][]> {
  const keys = (await tx(store, "readonly", (s) => s.getAllKeys())) as string[];
  const vals = await tx(store, "readonly", (s) => s.getAll());
  return Promise.all(
    keys.map(async (k, i) => [k, await decode<T>(vals[i])] as [string, T]),
  );
}

/** The lock record is the one value never sealed: it is what unseals the rest. */
export async function getLockRecord(): Promise<LockRecord | undefined> {
  return tx("kv", "readonly", (s) => s.get("__lock__")) as Promise<
    LockRecord | undefined
  >;
}

export function setLockRecord(record: LockRecord | null): Promise<void> {
  return serial(async () => {
    if (record) await tx("kv", "readwrite", (s) => s.put(record, "__lock__"));
    else await tx("kv", "readwrite", (s) => s.delete("__lock__"));
  });
}

/**
 * Re-seals every stored value under `next` (null = store in the clear).
 * Used when a PIN is set, changed or removed.
 */
export function rekeyAll(next: CryptoKey | null): Promise<void> {
  return serial(async () => {
    const snapshot: [StoreName, [string, unknown][]][] = [];
    for (const s of STORES) {
      const rows = (await entries<unknown>(s)).filter(
        ([k]) => k !== "__lock__",
      );
      snapshot.push([s, rows]);
    }
    activeKey = next;
    for (const [s, rows] of snapshot)
      for (const [k, v] of rows) await putNow(s, k, v);
  });
}

export function wipeEverything(): Promise<void> {
  return serial(async () => {
    for (const s of STORES) await tx(s, "readwrite", (st) => st.clear());
  });
}

/** Resolves once every queued write has landed. */
export function flush(): Promise<void> {
  return serial(async () => undefined);
}
