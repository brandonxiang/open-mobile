// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import {
  LocaleError,
  formatServerMessage,
  localeFromAcceptLanguage,
  localeFromEnv,
  localeFromRequest,
  localizeErrorMessage,
  t,
} from '../index';
import { serverMessages } from '../messages';

function placeholders(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!).sort();
}

describe('server i18n messages', () => {
  it('keeps the same keys and placeholders in both languages', () => {
    const zhKeys = Object.keys(serverMessages.zh).sort();
    const enKeys = Object.keys(serverMessages.en).sort();
    expect(enKeys).toEqual(zhKeys);
    for (const key of zhKeys as Array<keyof typeof serverMessages.zh>) {
      expect(placeholders(serverMessages.en[key]), key).toEqual(
        placeholders(serverMessages.zh[key]),
      );
    }
  });

  it('formats messages with params', () => {
    expect(t('zh', 'http.memoryNotFound')).toBe('记忆不存在');
    expect(t('en', 'http.memoryNotFound')).toBe('Memory not found');
    expect(t('en', 'lock.busy', { serial: 's1', kind: 'replay' })).toBe(
      'Device s1 is busy with replay; try again later.',
    );
    expect(formatServerMessage('en', 'step.tap', { target: 'Login' })).toBe('Tap Login');
  });
});

describe('server locale resolution', () => {
  it('reads Accept-Language, preferring zh or en', () => {
    expect(localeFromAcceptLanguage('zh-CN,zh;q=0.9,en;q=0.8')).toBe('zh');
    expect(localeFromAcceptLanguage('en-US,en;q=0.9')).toBe('en');
    expect(localeFromAcceptLanguage('fr-FR,fr;q=0.9')).toBeUndefined();
    expect(localeFromAcceptLanguage(undefined)).toBeUndefined();
  });

  it('reads the CLI locale from OPENMOB_LANG then LANG/LC_*', () => {
    expect(localeFromEnv({ OPENMOB_LANG: 'en', LANG: 'zh_CN.UTF-8' })).toBe('en');
    expect(localeFromEnv({ LANG: 'en_US.UTF-8' })).toBe('en');
    expect(localeFromEnv({ LC_ALL: 'zh_CN.UTF-8', LANG: 'en_US.UTF-8' })).toBe('zh');
    expect(localeFromEnv({})).toBe('zh');
  });

  it('prefers the explicit x-openmob-locale header over Accept-Language', () => {
    expect(
      localeFromRequest({
        headers: { 'x-openmob-locale': 'en', 'accept-language': 'zh-CN' },
      }),
    ).toBe('en');
    expect(localeFromRequest({ headers: { 'accept-language': 'en-US,en;q=0.9' } })).toBe('en');
    expect(localeFromRequest({ headers: {} })).toBe('zh');
  });
});

describe('LocaleError', () => {
  it('defaults its message to Chinese and localizes on demand', () => {
    const error = new LocaleError('http.memoryNotFound');
    expect(error.message).toBe('记忆不存在');
    expect(error.i18nKey).toBe('http.memoryNotFound');
    expect(localizeErrorMessage(error, 'en')).toBe('Memory not found');
    expect(localizeErrorMessage(new Error('raw message'), 'en')).toBe('raw message');
    expect(localizeErrorMessage('boom', 'zh')).toBe('boom');
  });
});
