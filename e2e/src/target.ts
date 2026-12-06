/**
 * Where the e2e test points. Everything is discovered from the site itself: the deployed
 * site serves /config.json with its API URLs (written at deploy time), and the Vite dev
 * server serves the same file locally. So the only input is the site URL.
 */
export interface Target {
  readonly siteUrl: string;
  readonly httpApiUrl: string;
  readonly wsUrl: string;
  readonly local: boolean;
}

export async function discoverTarget(siteUrl: string): Promise<Target> {
  const res = await fetch(new URL('/config.json', siteUrl), {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`GET ${siteUrl}/config.json returned ${res.status}`);
  const config: unknown = await res.json();
  if (!isConfig(config)) throw new Error(`Unexpected config.json: ${JSON.stringify(config)}`);
  const { hostname } = new URL(siteUrl);
  return {
    siteUrl,
    httpApiUrl: config.httpApiUrl,
    wsUrl: config.wsUrl,
    local: hostname === 'localhost' || hostname === '127.0.0.1',
  };
}

function isConfig(value: unknown): value is { httpApiUrl: string; wsUrl: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'httpApiUrl' in value &&
    typeof value.httpApiUrl === 'string' &&
    'wsUrl' in value &&
    typeof value.wsUrl === 'string'
  );
}

/**
 * The host passphrase. Locally it defaults to the dev server's; against a deployed
 * environment it must come from E2E_HOST_PASSPHRASE (a CircleCI secret), and the test stops
 * with a clear message rather than failing at the unlock screen.
 */
export function hostPassphrase(target: Target): string {
  const fromEnv = process.env['E2E_HOST_PASSPHRASE'];
  if (fromEnv) return fromEnv;
  if (target.local) return 'local-dev-passphrase';
  throw new Error(`E2E_HOST_PASSPHRASE is not set (needed to host a game on ${target.siteUrl}).`);
}
