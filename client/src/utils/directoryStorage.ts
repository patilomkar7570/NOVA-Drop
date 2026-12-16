const DB_NAME = 'nova_drop_storage';
const STORE_NAME = 'settings';
const DIR_HANDLE_KEY = 'download_dir_handle';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).showDirectoryPicker === 'function';
}

export async function getSavedDownloadDirectory(): Promise<FileSystemDirectoryHandle | null> {
  if (!isDirectoryPickerSupported()) return null;
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(DIR_HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveDownloadDirectory(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(handle, DIR_HANDLE_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function clearSavedDownloadDirectory(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(DIR_HANDLE_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

export async function pickDownloadDirectory(): Promise<FileSystemDirectoryHandle | null> {
  if (!isDirectoryPickerSupported()) return null;
  try {
    const handle: FileSystemDirectoryHandle = await (window as any).showDirectoryPicker({
      mode: 'readwrite',
    });
    await saveDownloadDirectory(handle);
    return handle;
  } catch (err: any) {
    if (err?.name === 'AbortError') return null;
    throw err;
  }
}

export async function ensureDirectoryPermission(
  handle: FileSystemDirectoryHandle,
  requestIfPrompt = true
): Promise<boolean> {
  try {
    const anyHandle = handle as any;
    const opts = { mode: 'readwrite' };
    if (typeof anyHandle.queryPermission === 'function') {
      const status = await anyHandle.queryPermission(opts);
      if (status === 'granted') return true;
    }
    if (requestIfPrompt && typeof anyHandle.requestPermission === 'function') {
      const status = await anyHandle.requestPermission(opts);
      return status === 'granted';
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Writes a file stream/Response directly into rootHandle following the exact
 * nested relativePath (e.g. "Folder/Subfolder/Sub2/file.ext"), creating all
 * intermediate directories automatically.
 */
export async function saveResponseToDirectory(
  rootHandle: FileSystemDirectoryHandle,
  relativePath: string,
  response: Response,
  onProgress?: (loaded: number, total: number) => void
): Promise<string> {
  const cleanPath = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = cleanPath.split('/').filter((p) => p && p !== '.' && p !== '..');
  const fileName = parts.pop() || 'file';

  let currentDir = rootHandle;
  for (const folderName of parts) {
    currentDir = await currentDir.getDirectoryHandle(folderName, { create: true });
  }

  const fileHandle = await currentDir.getFileHandle(fileName, { create: true });
  const writable = await (fileHandle as any).createWritable();

  const contentLengthHeader = response.headers.get('Content-Length');
  const total = contentLengthHeader ? parseInt(contentLengthHeader, 10) : 0;
  const serverSha = response.headers.get('X-NOVA-SHA256') || '';

  try {
    if (response.body) {
      const reader = response.body.getReader();
      let loaded = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          await writable.write(value);
          loaded += value.byteLength;
          if (onProgress) onProgress(loaded, total);
        }
      }
    } else {
      const buf = await response.arrayBuffer();
      await writable.write(buf);
      if (onProgress) onProgress(buf.byteLength, buf.byteLength);
    }
    await writable.close();
  } catch (err) {
    try {
      await writable.abort();
    } catch {}
    throw err;
  }

  return serverSha;
}
