import { create } from 'zustand';
import { AuthUserDTO } from '@civicpulse/types';

export interface ToastItem {
  id: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
}

interface AuthState {
  user: AuthUserDTO | null;
  accessToken: string | null;
  initialized: boolean;
  darkMode: boolean;
  toasts: ToastItem[];
  setSession: (user: AuthUserDTO, accessToken: string) => void;
  clearSession: () => void;
  setInitialized: (v: boolean) => void;
  toggleDarkMode: () => void;
  pushToast: (message: string, type?: ToastItem['type']) => void;
  dismissToast: (id: string) => void;
}

const persistedToken =
  typeof window !== 'undefined' ? sessionStorage.getItem('cp_access_token') : null;
const persistedUserRaw =
  typeof window !== 'undefined' ? sessionStorage.getItem('cp_user') : null;
const persistedUser = persistedUserRaw ? (JSON.parse(persistedUserRaw) as AuthUserDTO) : null;

export const useAuthStore = create<AuthState>((set) => ({
  user: persistedUser,
  accessToken: persistedToken,
  initialized: false,
  darkMode: false,
  toasts: [],
  setSession: (user, accessToken) => {
    sessionStorage.setItem('cp_access_token', accessToken);
    sessionStorage.setItem('cp_user', JSON.stringify(user));
    set({ user, accessToken, initialized: true });
  },
  clearSession: () => {
    sessionStorage.removeItem('cp_access_token');
    sessionStorage.removeItem('cp_user');
    set({ user: null, accessToken: null, initialized: true });
  },
  setInitialized: (initialized) => set({ initialized }),
  toggleDarkMode: () =>
    set((s) => {
      const next = !s.darkMode;
      document.documentElement.classList.toggle('dark', next);
      return { darkMode: next };
    }),
  pushToast: (message, type = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, type }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 4500);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
