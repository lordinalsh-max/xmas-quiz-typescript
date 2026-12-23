/**
 * Local development server: runs the SAME Lambda handlers as AWS, behind a plain Node HTTP
 * server and a `ws` WebSocket server, against DynamoDB Local.
 *
 * It plays API Gateway's part:
 *  - HTTP requests become APIGatewayProxyEventV2 events (route key, path parameters, headers);
 *  - a WebSocket upgrade runs the $connect handler first and refuses the handshake with its
 *    status code, like API Gateway does; messages go to $default and closes to $disconnect;
 *  - an idle timeout closes quiet connections with code 1001, like API Gateway (10 minutes by
 *    default; set WS_IDLE_TIMEOUT_MS lower to reproduce the fault in docs/debugging-with-wireshark.md).
 *
 * Traffic here is plain http:// and ws:// on localhost, so it can be inspected in Wireshark.
 *
 *   npm run db:up && npm run dev:backend
 */
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { WebSocketServer, WebSocket } from 'ws';
import {
  CreateTableCommand,
  DescribeTableCommand,
  ResourceNotFoundException,
} from '@aws-sdk/client-dynamodb';
import type { ServerMessage } from '@xmas-quiz/shared';
import { StaticHostKeyVerifier } from '../adapters/hostKey.ts';
import { cryptoIds, systemClock } from '../adapters/system.ts';
import type { AppDeps } from '../app/deps.ts';
import { createDynamoClient, toDocumentClient } from '../data/dynamo.ts';
import { GameRepository } from '../data/gameRepository.ts';
import { LibraryRepository } from '../data/libraryRepository.ts';
import { QuizRepository } from '../data/quizRepository.ts';
import { tableDefinition } from '../data/tableDefinition.ts';
import { createCreateGameHandler } from '../handlers/createGame.ts';
import { handler as healthHandler } from '../handlers/health.ts';
import type { HttpResult } from '../handlers/http.ts';
import { createJoinGameHandler } from '../handlers/joinGame.ts';
import { createQuizApiHandler } from '../handlers/quizApi.ts';
import {
  createConnectHandler,
  createDisconnectHandler,
  createMessageHandler,
  type WsConnectEvent,
  type WsEvent,
} from '../handlers/ws.ts';
import { log } from '../logger.ts';
import { LocalMediaStore } from './localMediaStore.ts';
import type { Broadcaster, SendResult } from '../ports.ts';
import { hashToken } from '../security.ts';

const PORT = Number(process.env['PORT'] ?? 3001);
const FRONTEND_ORIGIN = process.env['FRONTEND_ORIGIN'] ?? 'http://localhost:5173';
const TABLE_NAME = process.env['TABLE_NAME'] ?? 'xmas-quiz-local';
const DYNAMODB_ENDPOINT = process.env['DYNAMODB_ENDPOINT'] ?? 'http://localhost:8000';
const HOST_PASSPHRASE = process.env['HOST_PASSPHRASE'] ?? 'local-dev-passphrase';
const WS_IDLE_TIMEOUT_MS = Number(process.env['WS_IDLE_TIMEOUT_MS'] ?? 10 * 60 * 1000);
/** Uploaded GIFs and clips (git-ignored). The Vite dev server proxies /media here. */
const MEDIA_DIR =
  process.env['MEDIA_DIR'] ??
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.media');

// ------------------------------------------------------------------ broadcaster

/** The local stand-in for API Gateway's @connections API. */
class LocalBroadcaster implements Broadcaster {
  readonly sockets = new Map<string, WebSocket>();

  send(connectionId: string, message: ServerMessage): Promise<SendResult> {
    const socket = this.sockets.get(connectionId);
    if (socket?.readyState !== WebSocket.OPEN) return Promise.resolve('gone');
    socket.send(JSON.stringify(message));
    return Promise.resolve('sent');
  }
}

// ------------------------------------------------------------------------ setup

const client = createDynamoClient({ endpoint: DYNAMODB_ENDPOINT });
const db = toDocumentClient(client);
await ensureTable();

const broadcaster = new LocalBroadcaster();
const media = new LocalMediaStore(MEDIA_DIR, `http://localhost:${String(PORT)}/media-upload`);
const deps: AppDeps = {
  quizzes: new QuizRepository(db, TABLE_NAME),
  games: new GameRepository(db, TABLE_NAME),
  library: new LibraryRepository(db, TABLE_NAME),
  broadcaster,
  clock: systemClock,
  ids: cryptoIds,
  hostKey: new StaticHostKeyVerifier(hashToken(HOST_PASSPHRASE)),
  media,
  log,
};
const getDeps = () => deps;

const httpRoutes: {
  method: string;
  pattern: RegExp;
  routeKey: string;
  params: string[];
  handler: (e: APIGatewayProxyEventV2) => Promise<HttpResult>;
}[] = [
  {
    method: 'GET',
    pattern: /^\/health$/,
    routeKey: 'GET /health',
    params: [],
    handler: () => healthHandler(),
  },
  {
    method: 'POST',
    pattern: /^\/quizzes$/,
    routeKey: 'POST /quizzes',
    params: [],
    handler: createQuizApiHandler(getDeps),
  },
  {
    method: 'GET',
    pattern: /^\/quizzes$/,
    routeKey: 'GET /quizzes',
    params: [],
    handler: createQuizApiHandler(getDeps),
  },
  {
    method: 'GET',
    pattern: /^\/quizzes\/([^/]+)$/,
    routeKey: 'GET /quizzes/{quizId}',
    params: ['quizId'],
    handler: createQuizApiHandler(getDeps),
  },
  {
    method: 'PUT',
    pattern: /^\/quizzes\/([^/]+)$/,
    routeKey: 'PUT /quizzes/{quizId}',
    params: ['quizId'],
    handler: createQuizApiHandler(getDeps),
  },
  {
    method: 'POST',
    pattern: /^\/media\/upload-url$/,
    routeKey: 'POST /media/upload-url',
    params: [],
    handler: createQuizApiHandler(getDeps),
  },
  ...(
    [
      ['GET', 'GET /media/library', /^\/media\/library$/],
      ['POST', 'POST /media/library', /^\/media\/library$/],
      ['POST', 'POST /media/library/delete', /^\/media\/library\/delete$/],
    ] as const
  ).map(([method, routeKey, pattern]) => ({
    method,
    pattern,
    routeKey,
    params: [],
    handler: createQuizApiHandler(getDeps),
  })),
  {
    method: 'POST',
    pattern: /^\/games$/,
    routeKey: 'POST /games',
    params: [],
    handler: createCreateGameHandler(getDeps),
  },
  {
    method: 'POST',
    pattern: /^\/games\/join$/,
    routeKey: 'POST /games/join',
    params: [],
    handler: createJoinGameHandler(getDeps),
  },
];

const onConnect = createConnectHandler(getDeps);
const onDisconnect = createDisconnectHandler(getDeps);
const onMessage = createMessageHandler(getDeps);

// ------------------------------------------------------------------------- HTTP

const corsHeaders = {
  'access-control-allow-origin': FRONTEND_ORIGIN,
  'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
  'access-control-allow-headers': 'content-type,x-host-key',
  'access-control-max-age': '3600',
};

const server = http.createServer((req, res) => {
  void handleHttp(req, res).catch((error: unknown) => {
    console.error('HTTP handler crashed', error);
    res.writeHead(500, corsHeaders).end();
  });
});

async function handleHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', `http://localhost:${String(PORT)}`);
  const method = req.method ?? 'GET';

  if (method === 'OPTIONS') {
    res.writeHead(204, corsHeaders).end();
    return;
  }

  // S3's part: the presigned upload form.
  if (method === 'POST' && url.pathname === '/media-upload') {
    // Node's fetch needs `duplex: 'half'` to stream a request body; the DOM types omit it.
    const init: RequestInit & { duplex: 'half' } = {
      method,
      headers: { 'content-type': req.headers['content-type'] ?? '' },
      body: Readable.toWeb(req) as ReadableStream<Uint8Array>,
      duplex: 'half',
    };
    const request = new Request(url, init);
    const status = await media.acceptUpload(await request.formData());
    res.writeHead(status, corsHeaders).end();
    console.log(`POST /media-upload -> ${String(status)}`);
    return;
  }

  for (const route of httpRoutes) {
    const match = route.method === method ? route.pattern.exec(url.pathname) : null;
    if (!match) continue;

    const body = await readBody(req);
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') headers[name.toLowerCase()] = value;
    }
    const pathParameters = Object.fromEntries(
      route.params.map((name, i) => [name, decodeURIComponent(match[i + 1] ?? '')]),
    );
    const event = {
      routeKey: route.routeKey,
      rawPath: url.pathname,
      headers,
      pathParameters,
      body: body === '' ? undefined : body,
      isBase64Encoded: false,
    } as APIGatewayProxyEventV2;

    const result = await route.handler(event);
    res.writeHead(result.statusCode ?? 200, { ...corsHeaders, ...stringHeaders(result.headers) });
    res.end(result.body ?? '');
    console.log(`${method} ${url.pathname} -> ${String(result.statusCode)}`);
    return;
  }

  // CloudFront's part: uploaded files under /media/*. Checked after the API routes, because
  // GET /media/library is an API route here (in AWS the API has its own domain).
  if (method === 'GET' && url.pathname.startsWith('/media/')) {
    const file = await media.read(url.pathname.slice(1));
    if (file) {
      res.writeHead(200, { 'content-type': file.contentType }).end(file.body);
      return;
    }
  }

  res.writeHead(404, { ...corsHeaders, 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'No such route.' } }));
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function stringHeaders(headers: HttpResult['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers ?? {})) out[name] = String(value);
  return out;
}

// -------------------------------------------------------------------- WebSocket

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  void (async () => {
    const url = new URL(req.url ?? '/', `http://localhost:${String(PORT)}`);
    if (url.pathname !== '/ws') {
      socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
      return;
    }
    const connectionId = randomUUID();
    const connectEvent = {
      requestContext: { connectionId, requestTimeEpoch: Date.now() },
      queryStringParameters: Object.fromEntries(url.searchParams),
    } as unknown as WsConnectEvent;

    // Like API Gateway: $connect decides whether the handshake succeeds.
    const result = await onConnect(connectEvent);
    const status = typeof result === 'object' ? (result.statusCode ?? 200) : 200;
    if (status !== 200) {
      socket.end(`HTTP/1.1 ${String(status)} ${http.STATUS_CODES[status] ?? 'Error'}\r\n\r\n`);
      console.log(`WS connect refused (${String(status)})`);
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      broadcaster.sockets.set(connectionId, ws);
      console.log(`WS connected ${connectionId}`);
      attachSocket(ws, connectionId);
    });
  })().catch((error: unknown) => {
    console.error('Upgrade failed', error);
    socket.destroy();
  });
});

function attachSocket(ws: WebSocket, connectionId: string): void {
  const event = (body?: string): WsEvent =>
    ({
      requestContext: { connectionId, requestTimeEpoch: Date.now() },
      body,
    }) as unknown as WsEvent;

  // API Gateway closes a connection that has received no client messages for the idle timeout.
  let idleTimer: NodeJS.Timeout | undefined;
  const resetIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      console.log(`WS idle timeout ${connectionId} after ${String(WS_IDLE_TIMEOUT_MS)} ms`);
      ws.close(1001, 'Going away');
    }, WS_IDLE_TIMEOUT_MS);
  };
  resetIdle();

  ws.on('message', (data: Buffer) => {
    resetIdle();
    void onMessage(event(data.toString('utf8')));
  });
  ws.on('close', () => {
    clearTimeout(idleTimer);
    broadcaster.sockets.delete(connectionId);
    void onDisconnect(event());
    console.log(`WS closed ${connectionId}`);
  });
}

// ------------------------------------------------------------------------ start

server.listen(PORT, () => {
  console.log(
    `Local API on http://localhost:${String(PORT)}  WebSocket on ws://localhost:${String(PORT)}/ws`,
  );
  console.log(
    `Host passphrase: ${HOST_PASSPHRASE === 'local-dev-passphrase' ? 'local-dev-passphrase (default)' : '(from HOST_PASSPHRASE)'}`,
  );
  console.log(
    `Idle timeout: ${String(WS_IDLE_TIMEOUT_MS / 1000)} s · DynamoDB: ${DYNAMODB_ENDPOINT} table ${TABLE_NAME}`,
  );
});

async function ensureTable(): Promise<void> {
  try {
    await client.send(new DescribeTableCommand({ TableName: TABLE_NAME }));
  } catch (error) {
    if (!(error instanceof ResourceNotFoundException)) {
      throw new Error(`DynamoDB Local not reachable at ${DYNAMODB_ENDPOINT} - run: npm run db:up`, {
        cause: error,
      });
    }
    await client.send(new CreateTableCommand(tableDefinition(TABLE_NAME)));
    console.log(`Created table ${TABLE_NAME}`);
  }
}
