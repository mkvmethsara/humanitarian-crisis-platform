/* eslint-disable react-refresh/only-export-components */
import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import './theme.css';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'ha-theme';
const listeners = new Set<() => void>();

function readInitial(): Theme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* storage unavailable: fall back to light */
  }
  return 'light';
}

let current: Theme = readInitial();
// Apply immediately on import so the first paint already uses the saved theme.
document.documentElement.setAttribute('data-theme', current);

function setTheme(next: Theme) {
  current = next;
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* ignore */
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Shared by every page/component: no provider needed. */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, () => current);
  return { theme, setTheme, toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark') };
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  return children;
}
