import { invoke } from '@tauri-apps/api/core';
import type { SegmentImage } from '../types/qa';
import { arrayBufferToBase64 } from '../utils/downloadUtils';
import { isTauriRuntime } from './tmService';

/**
 * Image bytes of the segment screenshots: a SQLite table in the desktop app, an
 * IndexedDB store in the browser. Never part of the project JSON.
 */
interface StoredImage {
  id: string;
  projectId: string;
  blob: Blob;
}

const DB_NAME = 'hermes_images';
const STORE = 'images';

function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(DB_NAME, 1);
    opening.onupgradeneeded = () => {
      opening.result
        .createObjectStore(STORE, { keyPath: 'id' })
        .createIndex('projectId', 'projectId');
    };
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      tx.onabort = tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

export async function saveImage(
  projectId: string,
  image: SegmentImage,
  data: ArrayBuffer
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('save_project_image', {
      projectId,
      imageId: image.id,
      dataBase64: arrayBufferToBase64(data),
    });
    return;
  }
  const record: StoredImage = {
    id: image.id,
    projectId,
    blob: new Blob([data], { type: image.mime }),
  };
  await withStore('readwrite', (store) => store.put(record));
}

export async function loadImage(image: SegmentImage): Promise<Blob | null> {
  if (isTauriRuntime()) {
    const data = await invoke<ArrayBuffer>('load_project_image', {
      imageId: image.id,
    });
    return data.byteLength > 0 ? new Blob([data], { type: image.mime }) : null;
  }
  const record = await withStore<StoredImage | undefined>('readonly', (store) =>
    store.get(image.id)
  );
  return record?.blob ?? null;
}

/** Deletes every image of the project that is not in `keepIds`. */
export async function pruneImages(
  projectId: string,
  keepIds: readonly string[]
): Promise<void> {
  if (isTauriRuntime()) {
    await invoke('prune_project_images', { projectId, keepIds });
    return;
  }
  if (typeof indexedDB === 'undefined') return;
  const keys = await withStore('readonly', (store) =>
    store.index('projectId').getAllKeys(projectId)
  );
  for (const key of keys) {
    if (!keepIds.includes(String(key))) {
      await withStore('readwrite', (store) => store.delete(key));
    }
  }
}
