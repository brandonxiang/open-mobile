import { describe, expect, it } from 'vite-plus/test';
import { getDefaultAgentProviderModel, normalizeAgentProviderConfig } from './config';

describe('agent provider config', () => {
  it('keeps supported provider kinds', () => {
    expect(
      normalizeAgentProviderConfig({
        kind: 'deepseek',
        model: 'deepseek-reasoner',
      }),
    ).toEqual({
      kind: 'deepseek',
      model: 'deepseek-reasoner',
    });
  });

  it('defaults each provider to its expected model', () => {
    expect(getDefaultAgentProviderModel('codex')).toBe('gpt-5.4-mini');
    expect(getDefaultAgentProviderModel('openai')).toBe('gpt-4.1-mini');
    expect(getDefaultAgentProviderModel('deepseek')).toBe('deepseek-v4-flash');
  });

  it('falls back to codex for unknown provider kinds', () => {
    expect(normalizeAgentProviderConfig({ kind: 'unknown', model: '' })).toEqual({
      kind: 'codex',
      model: 'gpt-5.4-mini',
    });
  });
});
