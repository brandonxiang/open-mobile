export type AgentProviderKind = 'pi';

export interface AgentProviderConfig {
  kind: AgentProviderKind;
  model: string;
}

export const DEFAULT_AGENT_PROVIDER_CONFIG: AgentProviderConfig = {
  kind: 'pi',
  model: 'claude-sonnet-4-5',
};

export function getDefaultAgentProviderModel(_kind: AgentProviderKind) {
  return DEFAULT_AGENT_PROVIDER_CONFIG.model;
}

const STORAGE_KEY = 'openmobile.agent.provider';

export function loadAgentProviderConfig(): AgentProviderConfig {
  if (typeof window === 'undefined') {
    return DEFAULT_AGENT_PROVIDER_CONFIG;
  }

  try {
    const rawConfig = window.localStorage.getItem(STORAGE_KEY);
    if (!rawConfig) return DEFAULT_AGENT_PROVIDER_CONFIG;

    return normalizeAgentProviderConfig(JSON.parse(rawConfig));
  } catch {
    return DEFAULT_AGENT_PROVIDER_CONFIG;
  }
}

export function saveAgentProviderConfig(config: AgentProviderConfig) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeAgentProviderConfig(config)));
}

export function normalizeAgentProviderConfig(value: unknown): AgentProviderConfig {
  if (!value || typeof value !== 'object') {
    return DEFAULT_AGENT_PROVIDER_CONFIG;
  }

  const config = value as Partial<AgentProviderConfig>;
  const kind: AgentProviderKind = 'pi';
  const model =
    typeof config.model === 'string' && config.model.trim()
      ? config.model.trim()
      : DEFAULT_AGENT_PROVIDER_CONFIG.model;

  return { kind, model };
}
