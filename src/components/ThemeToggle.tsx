'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';

export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'codm-loadouts-theme-v2';
const THEME_EVENT = 'codm-loadouts-theme-change';

function getClientSnapshot(): ThemeMode {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function getServerSnapshot(): ThemeMode {
  return 'dark';
}

function applyThemeToDom(mode: ThemeMode) {
  if (typeof document === 'undefined') return;
  const isDark = mode === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  document.documentElement.style.colorScheme = mode;
  const themeColor = isDark ? '#09090B' : '#F8F9FB';
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  if (metas.length > 0) {
    metas.forEach((meta) => meta.setAttribute('content', themeColor));
  }
}

function subscribeTheme(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleSameTab = () => {
    onStoreChange();
  };

  const handleStorage = (event: StorageEvent) => {
    if (event.key === null) {
      applyThemeToDom('dark');
      onStoreChange();
      return;
    }
    if (event.key === STORAGE_KEY) {
      const next: ThemeMode = event.newValue === 'light' ? 'light' : 'dark';
      applyThemeToDom(next);
      onStoreChange();
    }
  };

  window.addEventListener(THEME_EVENT, handleSameTab);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(THEME_EVENT, handleSameTab);
    window.removeEventListener('storage', handleStorage);
  };
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribeTheme, getClientSnapshot, getServerSnapshot);

  const setTheme = useCallback((next: ThemeMode) => {
    applyThemeToDom(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors in restricted browsing modes
    }
    window.dispatchEvent(new CustomEvent<ThemeMode>(THEME_EVENT, { detail: next }));
  }, []);

  const toggleTheme = useCallback(() => {
    const current = getClientSnapshot();
    setTheme(current === 'dark' ? 'light' : 'dark');
  }, [setTheme]);

  return { theme, isDark: theme === 'dark', setTheme, toggleTheme };
}

interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className = '' }: ThemeToggleProps) {
  const { isDark, toggleTheme } = useTheme();

  // Hydration re-inserts the server theme-color tag, so sync it once more after mount.
  useEffect(() => applyThemeToDom(getClientSnapshot()), []);

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      aria-pressed={isDark}
      title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      className={`btn-tactile inline-flex size-11 shrink-0 items-center justify-center rounded border border-line bg-surface text-ink hover:border-edge hover:bg-raised ${className}`}
    >
      {isDark ? (
        <Sun className="size-4" aria-hidden="true" />
      ) : (
        <Moon className="size-4" aria-hidden="true" />
      )}
    </button>
  );
}
