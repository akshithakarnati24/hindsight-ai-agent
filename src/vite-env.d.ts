/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DATA_MODE?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** Set to "true" only for an intentional static preview build (never in production). */
  readonly VITE_ALLOW_PREVIEW?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
