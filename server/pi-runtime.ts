import path from 'node:path';
import {
  AuthStorage,
  DefaultResourceLoader,
  ModelRegistry,
  getAgentDir,
} from '@earendil-works/pi-coding-agent';

export type PiModel = ReturnType<ModelRegistry['getAll']>[number];

export interface PiModelOption {
  /** `provider/model`, the value the renderer stores and sends back. */
  id: string;
  provider: string;
  model: string;
  name: string;
}

export interface PiPromptTemplate {
  name: string;
  description: string;
  argumentHint?: string;
}

interface PiRuntime {
  authStorage: AuthStorage;
  modelRegistry: ModelRegistry;
}

let runtime: PiRuntime | undefined;

export function getPiRuntime(): PiRuntime {
  if (!runtime) {
    const authStorage = AuthStorage.create();
    registerEnvApiKeys(authStorage);
    runtime = {
      authStorage,
      modelRegistry: ModelRegistry.create(authStorage),
    };
  }

  return runtime;
}

/** `OPENMOBILE_*` env keys act as server-side credentials, like the old Electron main process. */
function registerEnvApiKeys(authStorage: AuthStorage) {
  const providerKeys: Array<[string, string[]]> = [
    ['deepseek', ['OPENMOBILE_DEEPSEEK_API_KEY', 'DEEPSEEK_API_KEY']],
    ['openai', ['OPENMOBILE_AI_API_KEY', 'OPENAI_API_KEY']],
    ['anthropic', ['OPENMOBILE_ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEY']],
  ];

  for (const [provider, names] of providerKeys) {
    const value = names.map((name) => process.env[name]).find(isNonEmpty);
    if (value) {
      authStorage.setRuntimeApiKey(provider, value);
    }
  }
}

function isNonEmpty(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function listAvailableModels(): PiModelOption[] {
  const { modelRegistry } = getPiRuntime();

  return modelRegistry.getAvailable().map((model) => ({
    id: `${model.provider}/${model.id}`,
    provider: model.provider,
    model: model.id,
    name: model.name ?? model.id,
  }));
}

/** Resolve a `provider/model` (or bare model id) string against pi's model registry. */
export function resolvePiModel(modelName: string): PiModel | undefined {
  const { modelRegistry } = getPiRuntime();
  const trimmed = modelName.trim();
  if (!trimmed) return undefined;

  return modelRegistry
    .getAll()
    .find((model) => `${model.provider}/${model.id}` === trimmed || model.id === trimmed);
}

export async function loadPromptTemplates(cwd: string): Promise<PiPromptTemplate[]> {
  try {
    const loader = new DefaultResourceLoader({
      cwd,
      agentDir: getAgentDir(),
      noExtensions: true,
      noSkills: true,
      noThemes: true,
      noContextFiles: true,
    });
    await loader.reload();
    return loader.getPrompts().prompts.map((prompt) => ({
      name: prompt.name,
      description: prompt.description ?? '',
      argumentHint: prompt.argumentHint,
    }));
  } catch {
    return [];
  }
}

export function resolveProjectRoot() {
  return path.basename(process.cwd()) === 'server'
    ? path.resolve(process.cwd(), '..')
    : process.cwd();
}
