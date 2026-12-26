export type AgentProviderKind = 'pi';

export interface AgentProviderConfig {
  kind: AgentProviderKind;
  /** `provider/model`, for example `openai/gpt-4.1-mini` or `deepseek/deepseek-chat`. */
  model: string;
}

export const DEFAULT_AGENT_MODEL = 'openai/gpt-4.1-mini';

export const DEFAULT_AGENT_PROVIDER_CONFIG: AgentProviderConfig = {
  kind: 'pi',
  model: DEFAULT_AGENT_MODEL,
};

export function getDefaultAgentProviderModel(_kind: AgentProviderKind) {
  return DEFAULT_AGENT_MODEL;
}

const STORAGE_KEY = 'openmobile.agent.provider';

export function loadAgentProviderConfig(): AgentProviderConfig {
  if (typeof window === 'undefined') {
    return normalizeAgentProviderConfig(undefined);
  }

  try {
    const rawConfig = window.localStorage.getItem(STORAGE_KEY);
    if (!rawConfig) return normalizeAgentProviderConfig(undefined);

    return normalizeAgentProviderConfig(JSON.parse(rawConfig));
  } catch {
    return normalizeAgentProviderConfig(undefined);
  }
}

export function saveAgentProviderConfig(config: AgentProviderConfig) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeAgentProviderConfig(config)));
}

export function normalizeAgentProviderConfig(value: unknown): AgentProviderConfig {
  const config = value && typeof value === 'object' ? (value as Partial<AgentProviderConfig>) : {};

  return {
    kind: 'pi',
    model: readString(config.model) ?? readEnvDefaults().model ?? DEFAULT_AGENT_MODEL,
  };
}

function readString(value: unknown) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** `VITE_AGENT_MODEL` is baked in at build time and acts as the default model. */
function readEnvDefaults() {
  const env = (import.meta.env || {}) as unknown as Record<string, string | undefined>;

  return {
    model: readString(env.VITE_AGENT_MODEL),
  };
}
