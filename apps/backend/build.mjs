// Bundles each Lambda into dist/<function>/index.mjs with esbuild.
//
// Why bundle (rather than zip src + node_modules):
//  - one small file per function → faster cold starts and smaller uploads;
//  - the AWS SDK version is the one in package-lock.json, not whatever the Lambda runtime
//    happens to ship;
//  - tree-shaking drops code a function never calls.
// Terraform zips each dist/<function> directory (infra/live/lambdas.tf).
import { build } from 'esbuild';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const outRoot = path.join(root, 'dist');

/** Lambda function name suffix → module and export that implements it. */
export const functions = {
  health: { module: 'src/handlers/health.ts', exportName: 'handler' },
  'quiz-api': { module: 'src/handlers/quizApi.ts', exportName: 'handler' },
  'create-game': { module: 'src/handlers/createGame.ts', exportName: 'handler' },
  'join-game': { module: 'src/handlers/joinGame.ts', exportName: 'handler' },
  'ws-connect': { module: 'src/handlers/ws.ts', exportName: 'connectHandler' },
  'ws-disconnect': { module: 'src/handlers/ws.ts', exportName: 'disconnectHandler' },
  'ws-message': { module: 'src/handlers/ws.ts', exportName: 'messageHandler' },
};

await rm(outRoot, { recursive: true, force: true });

for (const [name, { module, exportName }] of Object.entries(functions)) {
  const outdir = path.join(outRoot, name);
  await mkdir(outdir, { recursive: true });
  await build({
    // A virtual entry re-exports the chosen handler as `handler`, so every function's
    // Lambda handler setting is simply index.handler.
    stdin: {
      contents: `export { ${exportName} as handler } from './${module}';`,
      resolveDir: root,
      loader: 'ts',
      sourcefile: `${name}.entry.ts`,
    },
    bundle: true,
    platform: 'node',
    target: 'node26',
    format: 'esm',
    outfile: path.join(outdir, 'index.mjs'),
    minify: true,
    sourcemap: 'linked', // readable stack traces with NODE_OPTIONS=--enable-source-maps
    legalComments: 'none',
    // Some dependencies are CommonJS and call require() for Node built-ins; give the ESM
    // bundle a real `require` so those calls work.
    banner: {
      js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
    },
    logLevel: 'warning',
  });
  const { size } = await stat(path.join(outdir, 'index.mjs'));
  console.log(`${name.padEnd(14)} ${(size / 1024).toFixed(0).padStart(5)} KiB`);
}

// Smoke-check every bundle: it must load and export a `handler` function.
for (const name of Object.keys(functions)) {
  const mod = await import(pathToFileURL(path.join(outRoot, name, 'index.mjs')).href);
  if (typeof mod.handler !== 'function') throw new Error(`${name}: no handler export`);
}
const health = await import(pathToFileURL(path.join(outRoot, 'health', 'index.mjs')).href);
const res = await health.handler();
if (res.statusCode !== 200) throw new Error('health bundle returned ' + String(res.statusCode));
console.log('All bundles load; health returns 200.');
