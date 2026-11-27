// SECURITY: only these public values reach the browser bundle; a secret must never carry the VITE_ prefix.
interface ImportMetaEnv {
  readonly VITE_AB_BASE_URL: string;
  readonly VITE_AB_NAMESPACE: string;
  readonly VITE_AB_CLIENT_ID: string;
  readonly VITE_AB_REDIRECT_URI: string;
  // Optional: the public client ID of the Discord app used for account linking (ADR 008). Its secret stays in AGS.
  readonly VITE_DISCORD_CLIENT_ID?: string;
  // Optional: the public URL of the Liar's Table Service Extension (ADR 009). Unset, the client calls /table, which
  // Vite proxies in dev.
  readonly VITE_LIARS_TABLE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
