import { useCallback, useSyncExternalStore } from 'react';
import { messages, type Locale, type MessageKey, type TranslateFn } from './messages';

const STORAGE_KEY = 'openmob.locale';
const listeners = new Set<() => void>();

function readStoredLocale(): Locale | undefined {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'zh' || stored === 'en') return stored;
  } catch {
    /* storage unavailable */
  }
  return undefined;
}

export function detectLocale(): Locale {
  const stored = typeof window !== 'undefined' ? readStoredLocale() : undefined;
  if (stored) return stored;
  if (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('zh')) {
    return 'zh';
  }
  return 'en';
}

let currentLocale: Locale = detectLocale();

export function getLocale(): Locale {
  return currentLocale;
}

export function setLocale(locale: Locale, options: { persist?: boolean } = {}) {
  currentLocale = locale;
  if (options.persist !== false && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      /* storage unavailable */
    }
  }
  for (const listener of listeners) listener();
}

export function formatMessage(
  locale: Locale,
  key: MessageKey,
  params?: Record<string, string | number>,
): string {
  const template = messages[locale][key] ?? messages.zh[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** Non-hook translation for services and hooks; reads the current locale. */
export const translate: TranslateFn = (key, params) => formatMessage(currentLocale, key, params);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, getLocale);
}

export interface I18n {
  locale: Locale;
  t: TranslateFn;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
}

export function useI18n(): I18n {
  const locale = useLocale();
  const t = useCallback<TranslateFn>((key, params) => formatMessage(locale, key, params), [locale]);
  const change = useCallback((next: Locale) => setLocale(next), []);
  const toggle = useCallback(() => setLocale(currentLocale === 'zh' ? 'en' : 'zh'), []);
  return { locale, t, setLocale: change, toggleLocale: toggle };
}

export { messages };
export type { Locale, MessageKey, TranslateFn };
