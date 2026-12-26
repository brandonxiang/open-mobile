interface ImportMetaEnv {
  /** Build-time default for the AI model (`provider/model`); the settings dialog overrides it. */
  readonly VITE_AGENT_MODEL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
