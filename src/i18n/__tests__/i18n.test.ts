import { afterEach, describe, expect, it } from 'vite-plus/test';
import { detectLocale, formatMessage, getLocale, messages, setLocale } from '../index';

function placeholders(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!);
}

afterEach(() => {
  setLocale('zh', { persist: false });
  window.localStorage.clear();
});

describe('i18n messages', () => {
  it('keeps the same keys in both languages', () => {
    expect(Object.keys(messages.en).sort()).toEqual(Object.keys(messages.zh).sort());
  });

  it('keeps the same placeholders in both languages', () => {
    for (const key of Object.keys(messages.zh) as Array<keyof typeof messages.zh>) {
      expect(placeholders(messages.en[key]), key).toEqual(placeholders(messages.zh[key]));
    }
  });
});

describe('formatMessage', () => {
  it('interpolates parameters and leaves unknown placeholders untouched', () => {
    expect(formatMessage('zh', 'memory.stepsCount', { count: 3 })).toBe('3 步');
    expect(formatMessage('en', 'memory.stepsCount', { count: 3 })).toBe('3 steps');
    expect(formatMessage('en', 'agent.approvalTitle', { summary: 'tap' })).toBe(
      'Approval required: tap',
    );
    expect(formatMessage('en', 'memory.liveStepSuffix', {})).toBe(' · step {step}');
  });

  it('falls back to the key for unknown messages', () => {
    expect(formatMessage('en', 'does.not.exist' as never)).toBe('does.not.exist');
  });
});

describe('locale state', () => {
  it('persists the chosen locale unless asked not to', () => {
    setLocale('en');
    expect(getLocale()).toBe('en');
    expect(window.localStorage.getItem('openmob.locale')).toBe('en');

    setLocale('zh', { persist: false });
    expect(getLocale()).toBe('zh');
    expect(window.localStorage.getItem('openmob.locale')).toBe('en');
  });

  it('prefers the stored locale over the browser language', () => {
    window.localStorage.setItem('openmob.locale', 'en');
    expect(detectLocale()).toBe('en');
    window.localStorage.setItem('openmob.locale', 'zh');
    expect(detectLocale()).toBe('zh');
  });
});
