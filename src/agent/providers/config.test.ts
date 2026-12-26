import { describe, expect, it } from 'vite-plus/test';
import {
  DEFAULT_AGENT_BASE_URL,
  DEFAULT_AGENT_MODEL,
  getDefaultAgentProviderModel,
  normalizeAgentProviderConfig,
} from './config';

describe('agent provider config', () => {
  it('keeps user-provided values', () => {
    expect(
      normalizeAgentProviderConfig({
        kind: 'openai',
        baseUrl: 'https://api.deepseek.com/v1/',
        model: 'deepseek-chat',
        apiKey: 'sk-test',
      }),
    ).toEqual({
      kind: 'openai',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      apiKey: 'sk-test',
    });
  });

  it('defaults to the openai-compatible provider', () => {
    expect(getDefaultAgentProviderModel('openai')).toBe(DEFAULT_AGENT_MODEL);
  });

  it('falls back to defaults for unknown provider kinds and empty fields', () => {
    expect(normalizeAgentProviderConfig({ kind: 'unknown', model: '', baseUrl: '  ' })).toEqual({
      kind: 'openai',
      baseUrl: DEFAULT_AGENT_BASE_URL,
      model: DEFAULT_AGENT_MODEL,
      apiKey: '',
    });
  });
});
