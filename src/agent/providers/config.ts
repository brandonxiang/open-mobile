export type AgentProviderKind = 'command' | 'openai' | 'deepseek';

export interface AgentProviderConfig {
  kind: AgentProviderKind;
  model: string;
}

export const DEFAULT_AGENT_PROVIDER_CONFIG: AgentProviderConfig = {
  kind: 'command',
  model: 'gpt-4.1-mini',
};

export const DEFAULT_AGENT_PROVIDER_MODELS: Record<AgentProviderKind, string> = {
  command: 'gpt-4.1-mini',
  openai: 'gpt-4.1-mini',
  deepseek: 'deepseek-v4-flash',
};

export function getDefaultAgentProviderModel(kind: AgentProviderKind) {
  return DEFAULT_AGENT_PROVIDER_MODELS[kind];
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
  const kind = config.kind === 'openai' || config.kind === 'deepseek' ? config.kind : 'command';
  const model =
    typeof config.model === 'string' && config.model.trim()
      ? config.model.trim()
      : getDefaultAgentProviderModel(kind);

  return { kind, model };
}
