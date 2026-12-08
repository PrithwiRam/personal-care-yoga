interface CacheEntry<T> {
  data: T;
  updatedAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
const DEFAULT_MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes

export function getCachedData<T>(
  key: string,
  maxAgeMs: number = DEFAULT_MAX_AGE_MS,
): T | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.updatedAt > maxAgeMs) {
    memoryCache.delete(key);
    return null;
  }
  return entry.data as T;
}

export function setCachedData<T>(key: string, data: T): void {
  memoryCache.set(key, {
    data,
    updatedAt: Date.now(),
  });
}

export function invalidateStudioCache(prefix?: string): void {
  if (!prefix) {
    memoryCache.clear();
    return;
  }
  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
}

export function clearStudioCache(): void {
  memoryCache.clear();
}
