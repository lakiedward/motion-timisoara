/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_ANON_KEY: string
  readonly VITE_STRIPE_PUBLISHABLE_KEY: string
  readonly VITE_NATIVE_BUILD?: string
  readonly VITE_MOTI_AI?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
