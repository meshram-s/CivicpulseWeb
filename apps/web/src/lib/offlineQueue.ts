const QUEUE_KEY = 'civicpulse_offline_queue';

export interface OfflineAction {
  id: string;
  label: string;
  path: string;
  method: 'POST' | 'PATCH';
  body?: unknown;
  createdAt: string;
}

export function getOfflineQueue(): OfflineAction[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as OfflineAction[]) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineAction(action: Omit<OfflineAction, 'id' | 'createdAt'>): OfflineAction[] {
  const list = getOfflineQueue();
  list.push({
    ...action,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  });
  localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
  return list;
}

export function removeOfflineAction(id: string): OfflineAction[] {
  const list = getOfflineQueue().filter((a) => a.id !== id);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
  return list;
}
