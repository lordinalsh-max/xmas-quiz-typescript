// Post-deployment smoke test. Proves the deployed stack is wired together end to end without
// needing any secret: requests are crafted so each one reaches a Lambda AND DynamoDB, and the
// expected answer is a well-formed rejection.
//
// Usage: node scripts/smoke.mjs <terraform-outputs.json>
import { readFile } from 'node:fs/promises';
import https from 'node:https';
import { randomBytes } from 'node:crypto';

const outputs = JSON.parse(await readFile(process.argv[2] ?? 'tf-outputs.json', 'utf8'));
const value = (name) => {
  const v = outputs[name]?.value;
  if (typeof v !== 'string') throw new Error(`Missing Terraform output: ${name}`);
  return v;
};
const httpApi = value('http_api_url');
const wsUrl = value('ws_url');
const siteUrl = value('site_url');

let failures = 0;
async function check(name, fn) {
  const started = Date.now();
  try {
    await fn();
    console.log(`PASS ${name} (${Date.now() - started} ms)`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

/** fetch with a few retries: new Lambdas and CloudFront edges can take a moment. */
async function fetchWithRetry(url, init, attempts = 5) {
  let last;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
      if (res.status < 500) return res;
      last = new Error(`HTTP ${res.status}`);
    } catch (error) {
      last = error;
    }
    await new Promise((r) => setTimeout(r, 2_000 * (i + 1)));
  }
  throw last;
}

await check('GET /health returns 200', async () => {
  const res = await fetchWithRetry(`${httpApi}/health`);
  expect(res.status === 200, `status ${res.status}`);
  const body = await res.json();
  expect(body.ok === true, `body ${JSON.stringify(body)}`);
});

await check(
  'POST /games/join with an unknown code reaches DynamoDB (404 CODE_NOT_FOUND)',
  async () => {
    const res = await fetchWithRetry(`${httpApi}/games/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ joinCode: 'ZZZZZ', name: 'Smoke Test' }),
    });
    expect(res.status === 404, `status ${res.status}`);
    const body = await res.json();
    expect(body.error?.code === 'CODE_NOT_FOUND', `body ${JSON.stringify(body)}`);
  },
);

await check('quiz API rejects requests without the host passphrase (401)', async () => {
  const res = await fetchWithRetry(`${httpApi}/quizzes`);
  expect(res.status === 401, `status ${res.status}`);
});

await check(
  'WebSocket $connect for an unknown game reaches DynamoDB (handshake rejected 404)',
  async () => {
    // A raw upgrade request lets us read the HTTP status API Gateway returns from $connect.
    const url = new URL(
      `${wsUrl.replace(/^wss:/, 'https:')}?role=host&gameId=smoke-${Date.now()}&token=x`,
    );
    const status = await new Promise((resolve, reject) => {
      const req = https.request(url, {
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
        },
        timeout: 10_000,
      });
      req.on('upgrade', (res, socket) => {
        socket.destroy();
        resolve(res.statusCode);
      });
      req.on('response', (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', reject);
      req.end();
    });
    expect(status === 404, `status ${status}`);
  },
);

await check('site serves index.html with security headers', async () => {
  const res = await fetchWithRetry(siteUrl);
  expect(res.status === 200, `status ${res.status}`);
  expect((res.headers.get('content-type') ?? '').includes('text/html'), 'not HTML');
  expect(res.headers.get('strict-transport-security') !== null, 'missing HSTS');
  expect(res.headers.get('content-security-policy') !== null, 'missing CSP');
});

await check('site serves config.json pointing at this environment', async () => {
  const res = await fetchWithRetry(`${siteUrl}/config.json`);
  expect(res.status === 200, `status ${res.status}`);
  const config = await res.json();
  expect(config.httpApiUrl === httpApi, `httpApiUrl ${config.httpApiUrl}`);
  expect(config.wsUrl === wsUrl, `wsUrl ${config.wsUrl}`);
});

await check('unknown SPA route falls back to index.html (200)', async () => {
  const res = await fetchWithRetry(`${siteUrl}/join`);
  expect(res.status === 200, `status ${res.status}`);
});

if (failures > 0) {
  console.error(`\n${failures} smoke check(s) failed`);
  process.exit(1);
}
console.log('\nAll smoke checks passed');
