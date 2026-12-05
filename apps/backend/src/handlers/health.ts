import type { HttpResult } from './http.ts';
import { json } from './http.ts';

/** GET /health — used by the post-deploy smoke test. Touches no dependencies. */
export const handler = (): Promise<HttpResult> =>
  Promise.resolve(json(200, { ok: true, service: 'xmas-quiz' }));
