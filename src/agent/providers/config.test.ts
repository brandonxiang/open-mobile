import { describe, expect, it } from 'vite-plus/test';
import { getDefaultAgentProviderModel, normalizeAgentProviderConfig } from './config';

describe('agent provider config', () => {
  it('keeps user-provided model', () => {
    expect(
      normalizeAgentProviderConfig({
        kind: 'pi',
        model: 'gpt-4.1-mini',
      }),
    ).toEqual({
      kind: 'pi',
      model: 'gpt-4.1-mini',
    });
  });

  it('defaults to pi', () => {
    expect(getDefaultAgentProviderModel('pi')).toBe('claude-sonnet-4-5');
  });

  it('falls back to default for unknown provider kinds', () => {
    expect(normalizeAgentProviderConfig({ kind: 'unknown', model: '' })).toEqual({
      kind: 'pi',
      model: 'claude-sonnet-4-5',
    });
  });
});
