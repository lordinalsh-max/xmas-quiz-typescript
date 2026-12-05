import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import type { AppDeps } from '../app/deps.ts';
import { LiveService } from '../app/liveService.ts';
import { getDeps } from './composition.ts';

/**
 * The three WebSocket routes. @types/aws-lambda's WebSocket event type omits the query string
 * that $connect receives, so we extend it with an intersection type (`&`).
 */
export type WsEvent = APIGatewayProxyWebsocketEventV2;
export type WsConnectEvent = WsEvent & {
  readonly queryStringParameters?: Record<string, string | undefined> | null;
};
type WsResult = APIGatewayProxyResultV2;

/** $connect: a non-2xx response makes API Gateway reject the handshake. */
export function createConnectHandler(deps: () => AppDeps) {
  return async (event: WsConnectEvent): Promise<WsResult> => {
    const d = deps();
    const { connectionId } = event.requestContext;
    try {
      const result = await new LiveService(d).connect(connectionId, event.queryStringParameters);
      if (result.ok) {
        d.log.info('Connected', {
          connectionId,
          gameId: result.value.gameId,
          role: result.value.role,
        });
        return { statusCode: 200 };
      }
      d.log.warn('Connection rejected', { connectionId, reason: result.error });
      return { statusCode: result.error === 'GAME_NOT_FOUND' ? 404 : 401 };
    } catch (error) {
      d.log.error('Connect failed', { connectionId, error: String(error) });
      return { statusCode: 500 };
    }
  };
}

/** $disconnect: best effort — API Gateway doesn't guarantee it runs, hence connection TTLs. */
export function createDisconnectHandler(deps: () => AppDeps) {
  return async (event: WsEvent): Promise<WsResult> => {
    const d = deps();
    const { connectionId } = event.requestContext;
    try {
      await new LiveService(d).disconnect(connectionId);
      d.log.info('Disconnected', { connectionId });
    } catch (error) {
      d.log.error('Disconnect cleanup failed', { connectionId, error: String(error) });
    }
    return { statusCode: 200 };
  };
}

/**
 * $default: every client message. `requestTimeEpoch` is API Gateway's receive time — the
 * server-side timestamp used for deadlines and speed bonuses (ADR 0006).
 */
export function createMessageHandler(deps: () => AppDeps) {
  return async (event: WsEvent): Promise<WsResult> => {
    const d = deps();
    const { connectionId, requestTimeEpoch } = event.requestContext;
    try {
      await new LiveService(d).handleMessage(connectionId, event.body, requestTimeEpoch);
    } catch (error) {
      d.log.error('Message handling failed', { connectionId, error: String(error) });
      await d.broadcaster
        .send(connectionId, { type: 'error', code: 'INTERNAL', message: 'Something went wrong.' })
        .catch(() => undefined);
    }
    return { statusCode: 200 };
  };
}

export const connectHandler = createConnectHandler(getDeps);
export const disconnectHandler = createDisconnectHandler(getDeps);
export const messageHandler = createMessageHandler(getDeps);
