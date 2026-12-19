/** IndexedDB persistence: operations, handles, session snapshots (input-root grants) and the persistent digest cache. */
import type { OperationRecord } from "./types";

/** The IndexedDB database name and version (v5 adds the Digests store — the cross-session checksum/SHA dictionary, keyed by path and validated by size + mtime; the WrittenAt index backs the oldest-first eviction sweep). */
const DB_NAME = "DupeXam";
const DB_VERSION = 5;

/** The store names (Sessions: the input-root snapshots + the scan checkpoint; Manifests: the pre-move recovery-manifest copies; Digests: the persistent digest cache). */
export const STORES = ["Operations", "Handles", "Sessions", "Manifests", "Digests"] as const;

/** The open database (cached). */
let dbPromise: Promise<IDBDatabase> | null = null;

/** Open (and upgrade) the database. */
export function OpenDb(): Promise<IDBDatabase> {
  // The cached open.
  if (dbPromise) {
    return dbPromise;
  }
  dbPromise = new Promise((resolve, reject) => {
    // The open request.
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      // The store creation/repair on every upgrade (a schema change heals missing stores instead of silently orphaning them — ).
      const db = request.result;
      if (!db.objectStoreNames.contains("Operations")) {
        db.createObjectStore("Operations", { keyPath: "OpId" });
      }
      if (!db.objectStoreNames.contains("Handles")) {
        db.createObjectStore("Handles", { keyPath: "Id" });
      }
      if (!db.objectStoreNames.contains("Sessions")) {
        db.createObjectStore("Sessions", { keyPath: "Id" });
      }
      if (!db.objectStoreNames.contains("Manifests")) {
        db.createObjectStore("Manifests", { keyPath: "Id" });
      }
      // The digest-cache store (v5): one entry per remembered path, with the WrittenAt index the oldest-first eviction sweep walks.
      if (!db.objectStoreNames.contains("Digests")) {
        const digests = db.createObjectStore("Digests", { keyPath: "Key" });
        digests.createIndex("WrittenAt", "WrittenAt", { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // The cross-tab versionchange drain (another tab upgrading the schema invalidates this
      // cached handle: close it and clear the cache so the next call re-opens at the new version).
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      // The cached-rejection drop: a failed open stays cached for the session, so EVERY later DB call fails without a retry — clear the cache so the next call can re-open (a transient failure recovers on the next interaction).
      dbPromise = null;
      reject(request.error);
    };
    // The blocked-upgrade guard: another tab holding an older connection blocks this open FOREVER without a signal — surface it as a rejection with a clear reason instead of a hung promise every call awaits.
    request.onblocked = () => {
      dbPromise = null;
      reject(new Error("The DupeXam database upgrade is blocked by another open tab — close the other DupeXam tab and try again."));
    };
  });
  return dbPromise;
}

/** Put a record into a store. */
export async function PutRecord<T extends object>(store: (typeof STORES)[number], record: T): Promise<void> {
  // The write transaction.
  const db = await OpenDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    // The abort path (a quota-triggered abort fires onabort without a request-level error — the promise must settle, never hang).
    tx.onabort = () => reject(tx.error ?? new Error("The " + store + " transaction was aborted."));
  });
}

/** Read every record from a store. */
export async function AllRecords<T>(store: (typeof STORES)[number]): Promise<T[]> {
  // The read transaction.
  const db = await OpenDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const request = tx.objectStore(store).getAll();
    request.onsuccess = () => resolve(request.result as T[]);
    request.onerror = () => reject(request.error);
    // The transaction-level abort path (a version-change abort fires onabort with no request-level error — the promise must settle, never hang).
    tx.onabort = () => reject(tx.error ?? new Error(`The ${store} read transaction was aborted.`));
  });
}

/** Read one record by key. */
export async function GetRecord<T>(store: (typeof STORES)[number], key: string): Promise<T | undefined> {
  // The read transaction.
  const db = await OpenDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const request = tx.objectStore(store).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
    // The transaction-level abort path (same contract as the bulk read).
    tx.onabort = () => reject(tx.error ?? new Error(`The ${store} read transaction was aborted.`));
  });
}

/** Delete one record by key. */
export async function DeleteRecord(store: (typeof STORES)[number], key: string): Promise<void> {
  // The delete transaction.
  const db = await OpenDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    // The abort path (a quota-triggered abort fires onabort without a request-level error — the promise must settle, never hang).
    tx.onabort = () => reject(tx.error ?? new Error("The " + store + " transaction was aborted."));
  });
}

/** Put a batch of records into a store inside ONE transaction (a per-record transaction per digest — a 100k-file scan flushing its cache would have opened 100k transactions, each with its own commit latency). */
export async function PutRecordBatch<T extends object>(store: (typeof STORES)[number], records: T[]): Promise<void> {
  // The empty batch guard.
  if (!records.length) {
    return;
  }
  // The batch write transaction.
  const db = await OpenDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    const target = tx.objectStore(store);
    records.forEach((record) => {
      target.put(record);
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    // The abort path (a quota-triggered abort fires onabort without a request-level error — the promise must settle, never hang).
    tx.onabort = () => reject(tx.error ?? new Error("The " + store + " transaction was aborted."));
  });
}

/** Count the records in one store (the settings dialog's digest-cache stats line). */
export async function CountRecords(store: (typeof STORES)[number]): Promise<number> {
  // The count read.
  const db = await OpenDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const request = tx.objectStore(store).count();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    // The abort path (a version-change abort fires onabort with NO request-level error — the promise must settle, never hang: the digest-cache flush awaits this count with a busy-wait, so a hung count latches the flushing flag forever).
    tx.onabort = () => reject(tx.error ?? new Error("The " + store + " count transaction was aborted."));
  });
}

/** Delete the COUNT oldest records from a store through one of its indexes (the digest-cache eviction sweep — the index orders the walk oldest-first, so the eviction is a single cursor pass, not a full read + sort in memory). Returns the number of records removed. */
export async function DeleteOldestByIndex(store: (typeof STORES)[number], indexName: string, count: number): Promise<number> {
  // The empty-budget guard.
  if (count <= 0) {
    return 0;
  }
  // The eviction transaction.
  const db = await OpenDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    const cursorRequest = tx.objectStore(store).index(indexName).openCursor();
    let evicted = 0;
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      // The sweep stop condition (the budget is met — or the store ran out of records first).
      if (!cursor || evicted >= count) {
        resolve(evicted);
        return;
      }
      cursor.delete();
      evicted += 1;
      cursor.continue();
    };
    cursorRequest.onerror = () => reject(cursorRequest.error);
    // The abort path (the promise must settle, never hang).
    tx.onabort = () => reject(tx.error ?? new Error("The " + store + " transaction was aborted."));
  });
}

/** Clear one store. */
export async function ClearStore(store: (typeof STORES)[number]): Promise<void> {
  // The clear transaction.
  const db = await OpenDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    // The abort path (a quota-triggered abort fires onabort without a request-level error — the promise must settle, never hang).
    tx.onabort = () => reject(tx.error ?? new Error("The " + store + " transaction was aborted."));
  });
}

/** Persist an operation record. */
export async function RecordOperation(record: OperationRecord): Promise<void> {
  // The operations store write.
  await PutRecord("Operations", record);
}

/** The remembered directory-handle entries. */
export interface HandleEntry {
  /** The handle id (e.g. "LastOutput"). */
  Id: string;
  /** The directory handle. */
  Handle: FileSystemDirectoryHandle;
}

/** Remember a directory handle (the readwrite permission is verified BEFORE the remember — a handle
 * that cannot write never lands in the store to fail every later write path). */
export async function RememberHandle(id: string, handle: FileSystemDirectoryHandle): Promise<void> {
  // The permission probe (readwrite; a picker-granted handle is already granted, this is the gate).
  const probe = handle as FileSystemDirectoryHandle & {
    queryPermission?: (options: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  };
  if (probe.queryPermission) {
    try {
      const state = await probe.queryPermission({ mode: "readwrite" });
      if (state !== "granted") {
        // A read-only handle is not remembered for write paths — the recall would fail anyway.
        return;
      }
    } catch {
      // The probe itself failed — remember anyway (the recall path re-queries and degrades).
    }
  }
  // The handles store write.
  await PutRecord("Handles", { Id: id, Handle: handle } as unknown as object);
}

/** Recall a remembered directory handle — query the permission first, then REQUEST it when
 * the query says "prompt" (the callers run in gesture contexts: a picker button or a delete
 * confirm — the request is user-visible and answerable; the old query-only recall silently
 * degraded every later write to the download fallback). */
export async function RecallHandle(id: string): Promise<FileSystemDirectoryHandle | null> {
  // The handles store read.
  const entry = await GetRecord<HandleEntry>("Handles", id);
  if (!entry) {
    return null;
  }
  // The permission re-query (+ the gesture-context request when not yet granted).
  const handle = entry.Handle as FileSystemDirectoryHandle & {
    queryPermission?: (options: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
    requestPermission?: (options: { mode: "read" | "readwrite" }) => Promise<PermissionState>;
  };
  if (handle.queryPermission) {
    const state = await handle.queryPermission({ mode: "readwrite" });
    if (state !== "granted") {
      if (handle.requestPermission) {
        try {
          const requested = await handle.requestPermission({ mode: "readwrite" });
          if (requested !== "granted") {
            return null;
          }
        } catch {
          return null;
        }
      } else {
        return null;
      }
    }
  }
  return handle;
}
