import type {
  CachedPage,
  RelayConnectionConfig,
  SiteParser,
  StoryProfile,
} from '../types/archiver';

const PROFILES_KEY = 'foliovault.profiles.v1';
const PARSERS_KEY = 'foliovault.parsers.v1';
const RELAY_CONFIG_KEY = 'foliovault.relayConfig.v1';
const ACTIVE_PROFILE_KEY = 'foliovault.activeProfile.v1';

const DB_NAME = 'foliovault_local_cache';
const DB_VERSION = 1;
const CACHE_STORE = 'cached_pages';

let dbPromise: Promise<IDBDatabase> | null = null;
const memoryFallbackCache = new Map<string, CachedPage>();

function openCacheDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        const store = db.createObjectStore(CACHE_STORE, { keyPath: 'id' });
        store.createIndex('by_profile', 'profileId', { unique: false });
        store.createIndex('by_url', 'url', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open local cache database'));
  });
  return dbPromise;
}

export async function getAllCachedPages(): Promise<CachedPage[]> {
  try {
    const db = await openCacheDb();
    return await new Promise<CachedPage[]>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readonly');
      const req = tx.objectStore(CACHE_STORE).getAll();
      req.onsuccess = () => {
        const list = (req.result as CachedPage[]) || [];
        list.sort((a, b) => b.cachedAt.localeCompare(a.cachedAt));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return Array.from(memoryFallbackCache.values()).sort((a, b) =>
      b.cachedAt.localeCompare(a.cachedAt)
    );
  }
}

export async function saveCachedPage(page: CachedPage): Promise<void> {
  memoryFallbackCache.set(page.id, page);
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite');
      tx.objectStore(CACHE_STORE).put(page);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // memory fallback already updated
  }
}

export async function saveCachedPagesBatch(pages: CachedPage[]): Promise<void> {
  for (const p of pages) {
    memoryFallbackCache.set(p.id, p);
  }
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite');
      const store = tx.objectStore(CACHE_STORE);
      for (const p of pages) {
        store.put(p);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // fallback handled
  }
}

export async function deleteCachedPage(id: string): Promise<void> {
  memoryFallbackCache.delete(id);
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite');
      tx.objectStore(CACHE_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function clearAllCachedPages(): Promise<void> {
  memoryFallbackCache.clear();
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, 'readwrite');
      tx.objectStore(CACHE_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

function safeReadJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage quota exceeded or disabled
  }
}

export function loadProfiles(): StoryProfile[] | null {
  return safeReadJson<StoryProfile[]>(PROFILES_KEY);
}

export function saveProfiles(profiles: StoryProfile[]): void {
  safeWriteJson(PROFILES_KEY, profiles);
}

export function loadParsers(): SiteParser[] | null {
  return safeReadJson<SiteParser[]>(PARSERS_KEY);
}

export function saveParsers(parsers: SiteParser[]): void {
  safeWriteJson(PARSERS_KEY, parsers);
}

export function loadActiveProfileId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_PROFILE_KEY);
  } catch {
    return null;
  }
}

export function saveActiveProfileId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_PROFILE_KEY, id);
  } catch {
    // ignore
  }
}

export const DEFAULT_RELAY_CONFIG: RelayConnectionConfig = {
  baseUrl: 'http://127.0.0.1:47290',
  appId: '',
  authHeaderMode: 'bearer',
  apiKeyPrefix: '',
  lastApp: null,
  timeoutMs: 12000,
};

/**
 * Loads non-sensitive RelayBrowser connection preferences.
 * Note: the live Bearer API key is intentionally kept in React memory only.
 */
export function loadRelayConfig(): RelayConnectionConfig {
  const saved = safeReadJson<Partial<RelayConnectionConfig>>(RELAY_CONFIG_KEY);
  if (!saved) return DEFAULT_RELAY_CONFIG;
  return {
    baseUrl: typeof saved.baseUrl === 'string' && saved.baseUrl ? saved.baseUrl : DEFAULT_RELAY_CONFIG.baseUrl,
    appId: typeof saved.appId === 'string' ? saved.appId : '',
    authHeaderMode: saved.authHeaderMode === 'x-app-key' ? 'x-app-key' : 'bearer',
    apiKeyPrefix: typeof saved.apiKeyPrefix === 'string' ? saved.apiKeyPrefix : '',
    lastApp: saved.lastApp ?? null,
    timeoutMs: typeof saved.timeoutMs === 'number' ? saved.timeoutMs : 12000,
  };
}

export function saveRelayConfig(config: RelayConnectionConfig): void {
  safeWriteJson(RELAY_CONFIG_KEY, config);
}
