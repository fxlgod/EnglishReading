import { createContext, useContext } from 'react';

export const themes = {
  light: '素雅书卷',
  minimal: '现代极简',
  paper: '复古纸质',
  dark: '静谧夜读',
};
export type Theme = keyof typeof themes;
export function isTheme(value: unknown): value is Theme | 'system' {
  return typeof value === 'string' && (value === 'system' || Object.hasOwn(themes, value));
}

export type Preferences = {
  theme: Theme;
  fontSize: number;
  lineHeight: number;
  readingWidth: number;
  focus: boolean;
};
export const initial: Preferences = { theme: 'light', fontSize: 20, lineHeight: 1.95, readingWidth: 68, focus: false };
export const SettingsContext = createContext<{
  values: Preferences;
  ready: boolean;
  update: <K extends keyof Preferences>(id: K, value: Preferences[K]) => void;
} | null>(null);
export function useSettings() {
  return useContext(SettingsContext)!;
}
