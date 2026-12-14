import { randomInt, randomUUID } from 'node:crypto';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import type { ServerMessage } from '@xmas-quiz/shared';
import { StaticHostKeyVerifier } from '../../../src/adapters/hostKey.ts';
import type { AppDeps } from '../../../src/app/deps.ts';
import { GameRepository } from '../../../src/data/gameRepository.ts';
import { LibraryRepository } from '../../../src/data/libraryRepository.ts';
import { QuizRepository } from '../../../src/data/quizRepository.ts';
import type { WsConnectEvent, WsEvent } from '../../../src/handlers/ws.ts';
import type {
  Broadcaster,
  Clock,
  IdSource,
  Log,
  MediaStore,
  PresignedUpload,
  SendResult,
} from '../../../src/ports.ts';
import { hashToken } from '../../../src/security.ts';
import type { TestTable } from './dynamoLocal.ts';

export const HOST_PASSPHRASE = 'mince-pies-2026';

/** Captures every message each connection would have received. */
export class RecordingBroadcaster implements Broadcaster {
  readonly sent = new Map<string, ServerMessage[]>();
  readonly gone = new Set<string>();

  send(connectionId: string, message: ServerMessage): Promise<SendResult> {
    if (this.gone.has(connectionId)) return Promise.resolve('gone');
    const list = this.sent.get(connectionId) ?? [];
    list.push(message);
    this.sent.set(connectionId, list);
    return Promise.resolve('sent');
  }

  /** Messages received by a connection (optionally only of one type), then forgets them. */
  take<T extends ServerMessage['type']>(
    connectionId: string,
    type?: T,
  ): Extract<ServerMessage, { type: T }>[] {
    const all = this.sent.get(connectionId) ?? [];
    this.sent.set(connectionId, []);
    // A type predicate (`m is …`) tells the compiler what the filter leaves behind.
    return all.filter(
      (m): m is Extract<ServerMessage, { type: T }> => type === undefined || m.type === type,
    );
  }

  /** The single message of `type` this connection received; fails if there isn't exactly one. */
  only<T extends ServerMessage['type']>(
    connectionId: string,
    type: T,
  ): Extract<ServerMessage, { type: T }> {
    const matching = this.take(connectionId, type);
    if (matching.length !== 1) {
      throw new Error(`Expected one ${type} for ${connectionId}, got ${String(matching.length)}`);
    }
    return matching[0] as Extract<ServerMessage, { type: T }>;
  }
}

export class FakeClock implements Clock {
  constructor(public time = 1_700_000_000_000) {}
  now(): number {
    return this.time;
  }
  advance(ms: number): number {
    this.time += ms;
    return this.time;
  }
}

/**
 * Readable ids and tokens for tests. Two lessons are baked in here:
 *  - randomInt is a linear congruential generator; a naive "add 7 mod 28" only ever produced
 *    4 values and exhausted the join-code retries.
 *  - The seed and id prefix are random per instance. Test files share one table, and a fixed
 *    seed made every test generate the same join codes, so each test collided once more than
 *    the last until game creation gave up.
 */
export class SequenceIds implements IdSource {
  private n = 0;
  private seed = randomInt(1, 2_147_483_647);
  /** Unique per instance: test files share one table, so ids must not repeat across harnesses. */
  private readonly prefix = randomUUID().slice(0, 8);
  uuid(): string {
    return `${this.prefix}-id-${String((this.n += 1))}`;
  }
  secretToken(): string {
    return `${this.prefix}-token-${String((this.n += 1))}`;
  }
  randomInt(maxExclusive: number): number {
    this.seed = (this.seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return this.seed % maxExclusive;
  }
}

/** Records what would have been signed instead of calling S3. */
export class FakeMediaStore implements MediaStore {
  readonly plans: { key: string; contentType: string; maxBytes: number }[] = [];
  presignUpload(plan: {
    key: string;
    contentType: string;
    maxBytes: number;
  }): Promise<PresignedUpload> {
    this.plans.push(plan);
    return Promise.resolve({
      url: 'https://media.example.test/',
      fields: { key: plan.key, 'Content-Type': plan.contentType },
    });
  }
}

export const silentLog: Log = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

export interface Harness {
  readonly deps: AppDeps;
  readonly broadcaster: RecordingBroadcaster;
  readonly clock: FakeClock;
  readonly media: FakeMediaStore;
}

export function createHarness(table: TestTable): Harness {
  const broadcaster = new RecordingBroadcaster();
  const clock = new FakeClock();
  const media = new FakeMediaStore();
  return {
    broadcaster,
    clock,
    media,
    deps: {
      quizzes: new QuizRepository(table.db, table.tableName),
      games: new GameRepository(table.db, table.tableName),
      library: new LibraryRepository(table.db, table.tableName),
      broadcaster,
      clock,
      ids: new SequenceIds(),
      hostKey: new StaticHostKeyVerifier(hashToken(HOST_PASSPHRASE)),
      media,
      log: silentLog,
    },
  };
}

// --------------------------------------------------------------- events

/**
 * Builds just the parts of an API Gateway event our handlers read. The `as` assertion is
 * confined to test code: the real event has dozens of fields we don't use.
 */
export function httpEvent(options: {
  routeKey: string;
  body?: unknown;
  rawBody?: string;
  headers?: Record<string, string>;
  pathParameters?: Record<string, string>;
}): APIGatewayProxyEventV2 {
  return {
    routeKey: options.routeKey,
    headers: options.headers ?? {},
    pathParameters: options.pathParameters,
    body:
      options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
    isBase64Encoded: false,
  } as APIGatewayProxyEventV2;
}

export const hostHeaders = { 'x-host-key': HOST_PASSPHRASE };

export function wsEvent(connectionId: string, body?: unknown, requestTimeEpoch = 0): WsEvent {
  return {
    requestContext: { connectionId, requestTimeEpoch },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  } as WsEvent;
}

export function wsConnectEvent(
  connectionId: string,
  query: Record<string, string>,
): WsConnectEvent {
  return { ...wsEvent(connectionId), queryStringParameters: query };
}

export function parseBody(result: { body?: string | undefined }): unknown {
  return result.body === undefined ? undefined : JSON.parse(result.body);
}
