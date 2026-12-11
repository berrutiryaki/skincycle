import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DARK_COLORS, LIGHT_COLORS } from '../theme';
import { getThemeMode, saveThemeMode } from '../services/storageService';

const ThemeContext = createContext({
  themeMode: 'light',
  isDark: false,
  colors: LIGHT_COLORS,
  toggleTheme: () => {},
  setThemeMode: () => {},
});

export function ThemeProvider({ children }) {
  const [themeMode, setMode] = useState('light');

  useEffect(() => {
    let alive = true;
    getThemeMode()
      .then((m) => {
        if (alive && (m === 'light' || m === 'dark')) setMode(m);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const setThemeMode = useCallback((mode) => {
    const next = mode === 'dark' ? 'dark' : 'light';
    setMode(next);
    saveThemeMode(next).catch(() => {});
  }, []);

  const toggleTheme = useCallback(() => {
    setMode((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      saveThemeMode(next).catch(() => {});
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      themeMode,
      isDark: themeMode === 'dark',
      colors: themeMode === 'dark' ? DARK_COLORS : LIGHT_COLORS,
      toggleTheme,
      setThemeMode,
    }),
    [themeMode, toggleTheme, setThemeMode]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);

// Tema değişince stilleri yeniden üretir: const { styles, colors } = useThemedStyles(createStyles)
export function useThemedStyles(factory) {
  const { colors } = useTheme();
  const styles = useMemo(() => factory(colors), [factory, colors]);
  return { styles, colors };
}
