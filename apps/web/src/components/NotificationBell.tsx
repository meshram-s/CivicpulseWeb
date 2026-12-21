import React, { useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import { useAuthStore } from '../stores/authStore';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

export const NotificationBell: React.FC = () => {
  const [open, setOpen] = useState(false);
  const accessToken = useAuthStore((s) => s.accessToken);
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: async () => (await apiFetch<{ items: NotificationItem[]; unreadCount: number }>('/notifications')).data,
    enabled: Boolean(accessToken),
    refetchInterval: 30_000,
  });

  const readOne = useMutation({
    mutationFn: (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const readAll = useMutation({
    mutationFn: () => apiFetch('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const unread = data?.unreadCount ?? 0;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Open notifications"
        className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-card border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-800">
          <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2 dark:border-slate-700">
            <span className="text-xs font-semibold">Notifications</span>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => readAll.mutate()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              >
                <CheckCheck className="h-3.5 w-3.5" /> Mark all read
              </button>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700">
            {(!data?.items || data.items.length === 0) && (
              <p className="p-4 text-center text-xs text-slate-500">All caught up!</p>
            )}
            {data?.items.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => !n.readAt && readOne.mutate(n.id)}
                className={`block w-full px-3 py-2.5 text-left transition hover:bg-slate-50 dark:hover:bg-slate-700/60 ${
                  n.readAt ? 'opacity-70' : 'bg-blue-50/50 dark:bg-blue-950/20'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-1">
                    {n.title}
                  </span>
                  <span className="shrink-0 text-[10px] text-slate-500">
                    {formatRelativeTime(n.createdAt)}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                  {n.message}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
