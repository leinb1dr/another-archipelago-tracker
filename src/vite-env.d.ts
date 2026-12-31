/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CONNECTION_CHECK_INTERVAL_MS?: string;
  readonly VITE_CONNECTION_PROBE_TIMEOUT_MS?: string;
}
