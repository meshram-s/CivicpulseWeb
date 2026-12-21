import { prisma } from '../lib/prisma';

const cache = new Map<string, { value: unknown; expiresAt: number }>();
const CACHE_TTL_MS = 30_000;

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return hit.value as T;
  }
  try {
    const row = await prisma.setting.findUnique({ where: { key } });
    if (row && row.value !== null && row.value !== undefined) {
      cache.set(key, { value: row.value, expiresAt: Date.now() + CACHE_TTL_MS });
      return row.value as T;
    }
  } catch {
    // Use fallback if DB unavailable
  }
  return fallback;
}

export async function setSetting<T>(key: string, value: T): Promise<void> {
  await prisma.setting.upsert({
    where: { key },
    update: { value: value as object },
    create: { key, value: value as object },
  });
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

export function clearSettingCache(key?: string): void {
  if (key) cache.delete(key);
  else cache.clear();
}
