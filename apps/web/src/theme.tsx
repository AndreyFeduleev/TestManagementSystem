import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type ThemePreference = 'light' | 'dark' | 'system';
export type UiStyle = 'uikit' | 'liquid';

interface ThemeContextValue {
  theme: ThemePreference;
  resolvedTheme: 'light' | 'dark';
  setTheme: (next: ThemePreference) => void;
  uiStyle: UiStyle;
  setUiStyle: (next: UiStyle) => void;
}

const STORAGE_KEY = 'testfed_theme';
const UI_STYLE_STORAGE_KEY = 'testfed_ui_style';

function getSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function readStoredTheme(): ThemePreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // Ignore storage errors
  }
  return 'system';
}

function readStoredUiStyle(): UiStyle {
  try {
    const raw = localStorage.getItem(UI_STYLE_STORAGE_KEY);
    if (raw === 'uikit' || raw === 'liquid') return raw;
  } catch {
    // Ignore storage errors
  }
  return 'liquid';
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'system',
  resolvedTheme: 'light',
  setTheme: () => {},
  uiStyle: 'liquid',
  setUiStyle: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(() => readStoredTheme());
  const [uiStyle, setUiStyleState] = useState<UiStyle>(() => readStoredUiStyle());
  const [systemDark, setSystemDark] = useState<boolean>(() => getSystemDark());

  const resolvedTheme: 'light' | 'dark' =
    theme === 'dark' || (theme === 'system' && systemDark) ? 'dark' : 'light';

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', resolvedTheme === 'dark');
    }
  }, [resolvedTheme]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.uiStyle = uiStyle;
    }
  }, [uiStyle]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const setTheme = useCallback((next: ThemePreference) => {
    setThemeState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setUiStyle = useCallback((next: UiStyle) => {
    setUiStyleState(next);
    try {
      localStorage.setItem(UI_STYLE_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme, uiStyle, setUiStyle }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
