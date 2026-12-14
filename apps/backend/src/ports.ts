import type { ServerMessage } from '@xmas-quiz/shared';

/**
 * Ports: the interfaces the application needs from the outside world. Lambda wires in AWS
 * adapters; tests and the local dev server wire in in-memory ones. This is what lets the
 * integration tests drive the full WebSocket flow without API Gateway existing locally.
 */

export type SendResult = 'sent' | 'gone';

export interface Broadcaster {
  /** 'gone' means the connection no longer exists (closed tab, dead phone) — not an error. */
  send(connectionId: string, message: ServerMessage): Promise<SendResult>;
}

export interface Clock {
  now(): number;
}

export interface IdSource {
  /** Opaque identifiers for quizzes, games and players. */
  uuid(): string;
  /** Unguessable bearer secrets for hosts and players (256 bits). */
  secretToken(): string;
  /** Uniform random integer in [0, maxExclusive). */
  randomInt(maxExclusive: number): number;
}

export interface HostKeyVerifier {
  /** True if `candidate` is the host passphrase. */
  verify(candidate: string | undefined): Promise<boolean>;
}

/** The subset of Powertools Logger the application uses, so tests can pass a silent stub. */
export interface Log {
  info(message: string, extra?: Record<string, unknown>): void;
  warn(message: string, extra?: Record<string, unknown>): void;
  error(message: string, extra?: Record<string, unknown>): void;
}

export interface PresignedUpload {
  readonly url: string;
  readonly fields: Readonly<Record<string, string>>;
}

/** Where hosts' GIFs and song clips are uploaded (S3 in AWS, a local folder in dev). */
export interface MediaStore {
  /** Returns a short-lived form the browser can POST the file to directly. */
  presignUpload(plan: {
    readonly key: string;
    readonly contentType: string;
    readonly maxBytes: number;
  }): Promise<PresignedUpload>;
}
