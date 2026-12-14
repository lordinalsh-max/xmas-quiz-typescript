import { z } from 'zod';
import { ApiGatewayBroadcaster } from '../adapters/apiGatewayBroadcaster.ts';
import { SsmHostKeyVerifier } from '../adapters/hostKey.ts';
import { cryptoIds, systemClock } from '../adapters/system.ts';
import type { AppDeps } from '../app/deps.ts';
import { createDynamoClient, toDocumentClient } from '../data/dynamo.ts';
import { GameRepository } from '../data/gameRepository.ts';
import { LibraryRepository } from '../data/libraryRepository.ts';
import { QuizRepository } from '../data/quizRepository.ts';
import { log } from '../logger.ts';
import type { Broadcaster, MediaStore } from '../ports.ts';

/**
 * Composition root: the one place that reads environment variables and constructs real
 * adapters. Validated with zod so a missing variable fails loudly on the first request
 * instead of as a confusing `undefined` deep inside the SDK.
 */
const EnvSchema = z.object({
  TABLE_NAME: z.string().min(1),
  HOST_KEY_PARAMETER: z.string().min(1),
  WS_CALLBACK_URL: z.url().optional(),
  DYNAMODB_ENDPOINT: z.url().optional(),
  MEDIA_BUCKET: z.string().min(1).optional(),
});

let deps: AppDeps | undefined;

export interface DepsOptions {
  /**
   * Builds the media store from MEDIA_BUCKET. Passed in by the quiz API handler only, so the
   * S3 SDK (~200 KiB) is bundled into that one Lambda instead of all seven.
   */
  readonly mediaStore?: (bucket: string) => MediaStore;
}

/** Built lazily on first use, then reused while the Lambda container stays warm. */
export function getDeps(options: DepsOptions = {}): AppDeps {
  if (deps) return deps;
  const env = EnvSchema.parse(process.env);
  const db = toDocumentClient(createDynamoClient({ endpoint: env.DYNAMODB_ENDPOINT }));
  const built: AppDeps = {
    quizzes: new QuizRepository(db, env.TABLE_NAME),
    games: new GameRepository(db, env.TABLE_NAME),
    library: new LibraryRepository(db, env.TABLE_NAME),
    broadcaster: env.WS_CALLBACK_URL
      ? new ApiGatewayBroadcaster(env.WS_CALLBACK_URL)
      : noBroadcaster,
    clock: systemClock,
    ids: cryptoIds,
    hostKey: new SsmHostKeyVerifier(env.HOST_KEY_PARAMETER),
    media:
      env.MEDIA_BUCKET && options.mediaStore ? options.mediaStore(env.MEDIA_BUCKET) : noMediaStore,
    log,
  };
  deps = built;
  return built;
}

/** Functions that never broadcast (quiz API, health) aren't given the WebSocket endpoint. */
const noBroadcaster: Broadcaster = {
  send: () => Promise.reject(new Error('WS_CALLBACK_URL is not configured for this function')),
};

/** Only the quiz API uploads media, so only it is given the bucket name. */
const noMediaStore: MediaStore = {
  presignUpload: () =>
    Promise.reject(new Error('MEDIA_BUCKET is not configured for this function')),
};
