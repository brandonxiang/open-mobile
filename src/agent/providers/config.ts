export type AgentProviderKind = 'openai';

export interface AgentProviderConfig {
  kind: AgentProviderKind;
  /** OpenAI-compatible API base URL, for example `https://api.openai.com/v1`. */
  baseUrl: string;
  model: string;
  apiKey: string;
}

export const DEFAULT_AGENT_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_AGENT_MODEL = 'gpt-4.1-mini';

export const DEFAULT_AGENT_PROVIDER_CONFIG: AgentProviderConfig = {
  kind: 'openai',
  baseUrl: DEFAULT_AGENT_BASE_URL,
  model: DEFAULT_AGENT_MODEL,
  apiKey: '',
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
  const envDefaults = readEnvDefaults();

  return {
    kind: 'openai',
    baseUrl: normalizeBaseUrl(
      readString(config.baseUrl) ?? envDefaults.baseUrl ?? DEFAULT_AGENT_BASE_URL,
    ),
    model: readString(config.model) ?? envDefaults.model ?? DEFAULT_AGENT_MODEL,
    apiKey: readString(config.apiKey) ?? envDefaults.apiKey ?? '',
  };
}

function normalizeBaseUrl(value: string) {
  const trimmed = value.trim().replace(/\/+$/, '');
  return trimmed.length > 0 ? trimmed : DEFAULT_AGENT_BASE_URL;
}

function readString(value: unknown) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** `VITE_AGENT_*` variables are baked in at build time and act as defaults. */
function readEnvDefaults() {
  const env = (import.meta.env || {}) as unknown as Record<string, string | undefined>;

  return {
    baseUrl: readString(env.VITE_AGENT_BASE_URL),
    model: readString(env.VITE_AGENT_MODEL),
    apiKey: readString(env.VITE_AGENT_API_KEY),
  };
}
