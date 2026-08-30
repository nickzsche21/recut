import type { Project, Recording } from './types';

const DB = 'recut';
const STORE = 'takes';
const VERSION = 1;

type StoredTake = {
  id: string;
  createdAt: number;
  blob: Blob;
  camBlob?: Blob;
  mimeType: string;
  width: number;
  height: number;
  duration: number;
  hasAudio: boolean;
  motion: Recording['motion'];
  cursor: Recording['cursor'];
  cursorConfidence: number;
  clicks: Recording['clicks'];
  project: Project;
};

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB unavailable'));
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB write failed'));
    t.oncomplete = () => db.close();
  });
}

export async function saveTake(rec: Recording, project: Project) {
  const take: StoredTake = { ...rec, project };
  try {
    await tx('readwrite', (s) => s.put(take));
  } catch {
    // Storage pressure shouldn't lose the in-memory session.
  }
}

export async function listTakes(): Promise<StoredTake[]> {
  try {
    const all = await tx<StoredTake[]>('readonly', (s) => s.getAll() as IDBRequest<StoredTake[]>);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function loadTake(id: string): Promise<StoredTake | undefined> {
  try {
    return await tx<StoredTake>('readonly', (s) => s.get(id) as IDBRequest<StoredTake>);
  } catch {
    return undefined;
  }
}

export async function deleteTake(id: string) {
  try {
    await tx('readwrite', (s) => s.delete(id) as unknown as IDBRequest<undefined>);
  } catch {
    /* nothing to do */
  }
}

export function takeToRecording(t: StoredTake): Recording {
  return {
    id: t.id,
    createdAt: t.createdAt,
    blob: t.blob,
    camBlob: t.camBlob,
    mimeType: t.mimeType,
    width: t.width,
    height: t.height,
    duration: t.duration,
    hasAudio: t.hasAudio,
    motion: t.motion,
    cursor: t.cursor ?? [],
    cursorConfidence: t.cursorConfidence ?? 0,
    clicks: t.clicks ?? [],
  };
}

export type { StoredTake };
