/// <reference types="vite-plus/test" />

interface ImportMetaEnv {
  readonly APP_ENV: string;
  readonly NODE_ENV: string;
  readonly __DEV__: string;
  readonly VITE_AGENT_BASE_URL?: string;
  readonly VITE_AGENT_MODEL?: string;
  readonly VITE_AGENT_API_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
