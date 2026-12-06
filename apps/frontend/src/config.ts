import { z } from 'zod';

/**
 * Runtime configuration, fetched from /config.json at startup rather than baked into the
 * bundle: the deploy pipeline writes config.json per environment, so the exact build that
 * passed tests on staging is the one promoted to prod ("build once, deploy many").
 *
 * This module also keeps Vite-only features (import.meta.env) out of the app code, so Jest —
 * which doesn't run through Vite — can load every module.
 */
const AppConfigSchema = z.object({
  httpApiUrl: z.url(),
  wsUrl: z.string().regex(/^wss?:\/\//, 'wsUrl must start with ws:// or wss://'),
});

export type AppConfig = z.infer<typeof AppConfigSchema>;

export async function loadConfig(fetchImpl: typeof fetch = fetch): Promise<AppConfig> {
  const res = await fetchImpl('/config.json', { cache: 'no-store' });
  if (!res.ok) throw new Error(`Could not load /config.json (HTTP ${res.status})`);
  return AppConfigSchema.parse(await res.json());
}
