import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import type { ApiError, ApiErrorCode } from '@xmas-quiz/shared';
import type { Log } from '../ports.ts';

export type HttpEvent = APIGatewayProxyEventV2;
export type HttpResult = APIGatewayProxyStructuredResultV2;

export function json(statusCode: number, body: unknown): HttpResult {
  return {
    statusCode,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    body: JSON.stringify(body),
  };
}

export function apiError(statusCode: number, code: ApiErrorCode, message: string): HttpResult {
  const body: ApiError = { error: { code, message } };
  return json(statusCode, body);
}

/**
 * Parses the request body as JSON, returning `unknown` — the caller must validate it with zod
 * before use. HTTP APIs may base64-encode bodies, so handle that too.
 */
export function readJsonBody(event: HttpEvent): { ok: true; value: unknown } | { ok: false } {
  if (event.body === undefined || event.body === '') return { ok: true, value: undefined };
  const text = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/** HTTP API v2 lower-cases header names. */
export function header(event: HttpEvent, name: string): string | undefined {
  return event.headers[name.toLowerCase()];
}

/**
 * Wraps a handler so an unexpected exception becomes a logged 500 with no internals leaked.
 * Expected failures never reach here: they are Results mapped to 4xx by the handler.
 */
export async function withErrorHandling(
  log: Log,
  run: () => Promise<HttpResult>,
): Promise<HttpResult> {
  try {
    return await run();
  } catch (error) {
    log.error('Unhandled error', {
      error:
        error instanceof Error
          ? { name: error.name, message: error.message, stack: error.stack }
          : String(error),
    });
    return apiError(500, 'INTERNAL', 'Something went wrong.');
  }
}
