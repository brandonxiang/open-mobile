import { serverMessages, type ServerLocale, type ServerMessageKey } from './messages';

export type { ServerLocale, ServerMessageKey };
export type ServerTranslateFn = (
  key: ServerMessageKey,
  params?: Record<string, string | number>,
) => string;

export function isServerLocale(value: unknown): value is ServerLocale {
  return value === 'zh' || value === 'en';
}

export function normalizeServerLocale(value: unknown, fallback: ServerLocale = 'zh'): ServerLocale {
  return isServerLocale(value) ? value : fallback;
}

export function localeFromAcceptLanguage(
  header: string | undefined | null,
): ServerLocale | undefined {
  if (!header) return undefined;
  const first = header.split(',')[0]?.trim().toLowerCase() ?? '';
  if (first.startsWith('zh')) return 'zh';
  if (first.startsWith('en')) return 'en';
  return undefined;
}

/** CLI locale: OPENMOB_LANG overrides the system LC_ALL / LC_MESSAGES / LANG. */
export function localeFromEnv(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {},
): ServerLocale {
  if (isServerLocale(env.OPENMOB_LANG)) return env.OPENMOB_LANG;
  const raw = (env.LC_ALL || env.LC_MESSAGES || env.LANG || '').toLowerCase();
  if (raw.startsWith('zh')) return 'zh';
  if (raw.startsWith('en')) return 'en';
  return 'zh';
}

export interface LocaleRequest {
  headers: Record<string, string | string[] | undefined>;
}

/** Request locale: explicit `x-openmob-locale` header, then Accept-Language, then fallback. */
export function localeFromRequest(req: LocaleRequest, fallback: ServerLocale = 'zh'): ServerLocale {
  const explicit = req.headers['x-openmob-locale'];
  const value = Array.isArray(explicit) ? explicit[0] : explicit;
  if (isServerLocale(value)) return value;
  const acceptLanguage = req.headers['accept-language'];
  const header = Array.isArray(acceptLanguage) ? acceptLanguage[0] : acceptLanguage;
  return localeFromAcceptLanguage(header) ?? fallback;
}

export function formatServerMessage(
  locale: ServerLocale,
  key: ServerMessageKey,
  params?: Record<string, string | number>,
): string {
  const template = serverMessages[locale][key] ?? serverMessages.zh[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

export function t(
  locale: ServerLocale,
  key: ServerMessageKey,
  params?: Record<string, string | number>,
): string {
  return formatServerMessage(locale, key, params);
}

export function translateFor(locale: ServerLocale): ServerTranslateFn {
  return (key, params) => formatServerMessage(locale, key, params);
}

/**
 * An error carrying a message key. `message` defaults to the Chinese text so existing callers and
 * logs stay readable; HTTP routes call `localizeErrorMessage(error, locale)` for the response.
 */
export class LocaleError extends Error {
  readonly i18nKey: ServerMessageKey;
  readonly params?: Record<string, string | number>;

  constructor(
    key: ServerMessageKey,
    params?: Record<string, string | number>,
    locale: ServerLocale = 'zh',
  ) {
    super(formatServerMessage(locale, key, params));
    this.name = 'LocaleError';
    this.i18nKey = key;
    this.params = params;
  }
}

export function localizeErrorMessage(error: unknown, locale: ServerLocale): string {
  if (error instanceof LocaleError) {
    return formatServerMessage(locale, error.i18nKey, error.params);
  }
  return error instanceof Error ? error.message : String(error);
}
