import { randomUUID } from 'node:crypto';
import { CreateTableCommand, DeleteTableCommand } from '@aws-sdk/client-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { createDynamoClient, toDocumentClient } from '../../../src/data/dynamo.ts';
import { tableDefinition } from '../../../src/data/tableDefinition.ts';

export interface TestTable {
  readonly db: DynamoDBDocumentClient;
  readonly tableName: string;
  readonly drop: () => Promise<void>;
}

/** A fresh table per test file: isolation without cleanup between tests, and parallel-safe. */
export async function createTestTable(): Promise<TestTable> {
  const client = createDynamoClient({ endpoint: process.env['DYNAMODB_ENDPOINT'] });
  const tableName = `test-${randomUUID()}`;
  await client.send(new CreateTableCommand(tableDefinition(tableName)));
  return {
    db: toDocumentClient(client),
    tableName,
    drop: async () => {
      await client.send(new DeleteTableCommand({ TableName: tableName }));
      client.destroy(); // DocumentClient.destroy() is a no-op; the raw client owns the sockets
    },
  };
}
