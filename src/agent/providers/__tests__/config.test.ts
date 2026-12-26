import { describe, expect, it } from 'vite-plus/test';
import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_APPROVAL_MODE,
  getDefaultAgentProviderModel,
  normalizeAgentProviderConfig,
} from '../config';

describe('agent provider config', () => {
  it('keeps the user-provided model and approval mode', () => {
    expect(
      // 旧版本存过 apiKey / baseUrl，读取时应被忽略
      normalizeAgentProviderConfig({
        kind: 'pi',
        model: 'deepseek/deepseek-chat',
        approval: 'always-ask',
        apiKey: 'sk-old',
        baseUrl: 'https://api.deepseek.com/v1',
      }),
    ).toEqual({
      kind: 'pi',
      model: 'deepseek/deepseek-chat',
      approval: 'always-ask',
    });
  });

  it('defaults to the pi provider', () => {
    expect(getDefaultAgentProviderModel('pi')).toBe(DEFAULT_AGENT_MODEL);
  });

  it('falls back to defaults for unknown provider kinds and empty fields', () => {
    expect(normalizeAgentProviderConfig({ kind: 'unknown', model: '' })).toEqual({
      kind: 'pi',
      model: DEFAULT_AGENT_MODEL,
      approval: DEFAULT_APPROVAL_MODE,
    });
    expect(normalizeAgentProviderConfig({ approval: 'whatever' }).approval).toBe(
      DEFAULT_APPROVAL_MODE,
    );
  });
});
