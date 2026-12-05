import {
  ApiGatewayManagementApiClient,
  GoneException,
  PostToConnectionCommand,
} from '@aws-sdk/client-apigatewaymanagementapi';
import type { ServerMessage } from '@xmas-quiz/shared';
import type { Broadcaster, SendResult } from '../ports.ts';

const encoder = new TextEncoder();

/**
 * Sends to WebSocket clients through API Gateway's management API (the "@connections"
 * endpoint). `callbackUrl` is https://{api-id}.execute-api.{region}.amazonaws.com/{stage}.
 */
export class ApiGatewayBroadcaster implements Broadcaster {
  private readonly client: ApiGatewayManagementApiClient;

  constructor(callbackUrl: string) {
    this.client = new ApiGatewayManagementApiClient({ endpoint: callbackUrl });
  }

  async send(connectionId: string, message: ServerMessage): Promise<SendResult> {
    try {
      await this.client.send(
        new PostToConnectionCommand({
          ConnectionId: connectionId,
          Data: encoder.encode(JSON.stringify(message)),
        }),
      );
      return 'sent';
    } catch (error) {
      // 410 Gone: the client disconnected and $disconnect may not have run yet.
      if (error instanceof GoneException) return 'gone';
      throw error;
    }
  }
}
