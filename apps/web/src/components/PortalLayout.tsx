import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogOut, MapPin, Moon, Sun, WifiOff } from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import { apiFetch } from '../lib/api';
import { disconnectSocket, getSocket } from '../lib/socket';
import { useQueryClient } from '@tanstack/react-query';
import { NotificationBell } from './NotificationBell';
import { LanguageSwitcher } from './LanguageSwitcher';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  active?: boolean;
  onClick?: () => void;
  to?: string;
}

interface PortalLayoutProps {
  title: string;
  subtitle?: string;
  navItems?: NavItem[];
  mobileBottomNav?: boolean;
  accentColor?: string;
  children: React.ReactNode;
}

export const PortalLayout: React.FC<PortalLayoutProps> = ({
  title,
  subtitle,
  navItems = [],
  mobileBottomNav = false,
  accentColor = 'bg-primary',
  children,
}) => {
  const { user, clearSession, darkMode, toggleDarkMode, pushToast } = useAuthStore();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [offline, setOffline] = useState(!navigator.onLine);

  useEffect(() => {
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Realtime Socket.io updates invalidate TanStack Query caches live
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const refresh = () => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
      qc.invalidateQueries({ queryKey: ['my-reports'] });
      qc.invalidateQueries({ queryKey: ['analytics'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    const onEscalated = (payload: { ticketNo?: string; level?: number }) => {
      pushToast(`Ticket ${payload.ticketNo || ''} escalated to L${payload.level ?? 1}`, 'warning');
      refresh();
    };
    const onSlaWarn = (payload: { ticketNo?: string; stage?: number }) => {
      pushToast(`SLA warning (${payload.stage}%) on ${payload.ticketNo || 'ticket'}`, 'warning');
      refresh();
    };
    socket.on('ticket.created', refresh);
    socket.on('ticket.updated', refresh);
    socket.on('ticket.escalated', onEscalated);
    socket.on('sla.warning', onSlaWarn);
    socket.on('detection.new', () => qc.invalidateQueries({ queryKey: ['detections'] }));
    return () => {
      socket.off('ticket.created', refresh);
      socket.off('ticket.updated', refresh);
      socket.off('ticket.escalated', onEscalated);
      socket.off('sla.warning', onSlaWarn);
      socket.off('detection.new');
    };
  }, [qc, pushToast]);

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless
    }
    disconnectSocket();
    clearSession();
    navigate('/');
  };

  return (
    <div className="min-h-screen bg-bg dark:bg-slate-900 text-slate-900 dark:text-slate-100">
      {offline && (
        <div className="flex items-center justify-center gap-2 bg-amber-600 px-3 py-1.5 text-xs font-medium text-white">
          <WifiOff className="h-3.5 w-3.5" /> Offline mode active — queued field actions will sync when reconnected.
        </div>
      )}

      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur no-print">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white ${accentColor}`}>
              <MapPin className="h-5 w-5" aria-hidden="true" />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold leading-tight">{title}</h1>
              {subtitle && <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{subtitle}</p>}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="Toggle dark mode"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <NotificationBell />
            <div className="hidden sm:flex flex-col text-right leading-tight">
              <span className="text-xs font-semibold">{user?.name}</span>
              <span className="text-[10px] text-slate-500">{user?.role.replace(/_/g, ' ')}</span>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Log out"
              className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-slate-600 hover:bg-red-50 hover:text-danger dark:text-slate-200"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <div className={`mx-auto flex max-w-7xl ${mobileBottomNav ? 'pb-20 sm:pb-6' : 'pb-8'}`}>
        {navItems.length > 0 && !mobileBottomNav && (
          <aside className="hidden md:flex w-56 shrink-0 flex-col gap-1 border-r border-slate-200 dark:border-slate-800 p-3 no-print">
            {navItems.map((item) =>
              item.to ? (
                <Link
                  key={item.id}
                  to={item.to}
                  className={`flex items-center gap-2.5 rounded-control px-3 py-2 text-sm font-medium transition ${
                    item.active
                      ? 'bg-primary-light text-primary dark:bg-primary/20 dark:text-blue-200'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </Link>
              ) : (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className={`flex items-center gap-2.5 rounded-control px-3 py-2 text-left text-sm font-medium transition ${
                    item.active
                      ? 'bg-primary-light text-primary dark:bg-primary/20 dark:text-blue-200'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ),
            )}
          </aside>
        )}

        <main className="flex-1 min-w-0 p-4">
          {navItems.length > 0 && !mobileBottomNav && (
            <div className="mb-4 flex md:hidden gap-1.5 overflow-x-auto pb-1 no-print">
              {navItems.map((item) =>
                item.to ? (
                  <Link
                    key={item.id}
                    to={item.to}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
                      item.active ? 'bg-primary text-white' : 'bg-white border border-slate-200 text-slate-700'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </Link>
                ) : (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onClick}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
                      item.active ? 'bg-primary text-white' : 'bg-white border border-slate-200 text-slate-700'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ),
              )}
            </div>
          )}
          {children}
        </main>
      </div>

      {mobileBottomNav && navItems.length > 0 && (
        <nav className="fixed bottom-0 inset-x-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white py-2 dark:border-slate-800 dark:bg-slate-900 sm:hidden">
          {navItems.map((item) =>
            item.to ? (
              <Link
                key={item.id}
                to={item.to}
                className={`flex flex-col items-center gap-0.5 text-[11px] font-medium ${
                  item.active ? 'text-primary' : 'text-slate-500'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </Link>
            ) : (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`flex flex-col items-center gap-0.5 text-[11px] font-medium ${
                  item.active ? 'text-primary' : 'text-slate-500'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ),
          )}
        </nav>
      )}
    </div>
  );
};
