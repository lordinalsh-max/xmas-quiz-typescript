import type { ServerMessage } from '@xmas-quiz/shared';
import type { Connection } from '../data/items.ts';
import type { AppDeps } from './deps.ts';

/**
 * Sends a (possibly personalised) message to many connections in parallel. One dead phone must
 * never stop the others getting the question, so failures are isolated per connection:
 * 'gone' connections are cleaned up, anything else is logged.
 */
export async function sendToAll(
  deps: Pick<AppDeps, 'broadcaster' | 'games' | 'log'>,
  connections: readonly Connection[],
  messageFor: (connection: Connection) => ServerMessage | null,
): Promise<void> {
  await Promise.all(
    connections.map(async (connection) => {
      const message = messageFor(connection);
      if (!message) return;
      try {
        const result = await deps.broadcaster.send(connection.connectionId, message);
        if (result === 'gone') await deps.games.removeConnection(connection.connectionId);
      } catch (error) {
        deps.log.warn('Failed to send to connection', {
          connectionId: connection.connectionId,
          messageType: message.type,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }),
  );
}
