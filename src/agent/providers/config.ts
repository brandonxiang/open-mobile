import { APPROVAL_MODES, type ApprovalMode } from '../types';

export type AgentProviderKind = 'pi';

export interface AgentProviderConfig {
  kind: AgentProviderKind;
  /** `provider/model`, for example `deepseek/deepseek-v4-flash` or `openai/gpt-4.1-mini`. */
  model: string;
  approval: ApprovalMode;
}

export const DEFAULT_AGENT_MODEL = 'deepseek/deepseek-v4-flash';
export const DEFAULT_APPROVAL_MODE: ApprovalMode = 'auto-safe';

export const DEFAULT_AGENT_PROVIDER_CONFIG: AgentProviderConfig = {
  kind: 'pi',
  model: DEFAULT_AGENT_MODEL,
  approval: DEFAULT_APPROVAL_MODE,
};

export function getDefaultAgentProviderModel(_kind: AgentProviderKind) {
  return DEFAULT_AGENT_MODEL;
}

const STORAGE_KEY = 'openmob.agent.provider';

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
    approval: readApprovalMode(config.approval),
  };
}

function readApprovalMode(value: unknown): ApprovalMode {
  return APPROVAL_MODES.includes(value as ApprovalMode)
    ? (value as ApprovalMode)
    : DEFAULT_APPROVAL_MODE;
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
