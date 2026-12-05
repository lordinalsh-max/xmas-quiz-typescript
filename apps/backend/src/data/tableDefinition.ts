import type { CreateTableCommandInput } from '@aws-sdk/client-dynamodb';
import { QUIZ_LIST_INDEX } from './keys.ts';

/**
 * The table as integration tests create it in DynamoDB Local. Terraform (Phase 4) declares the
 * same shape in HCL; keep the two in step. TTL is enabled separately (UpdateTimeToLive).
 */
export function tableDefinition(tableName: string): CreateTableCommandInput {
  return {
    TableName: tableName,
    BillingMode: 'PAY_PER_REQUEST',
    AttributeDefinitions: [
      { AttributeName: 'PK', AttributeType: 'S' },
      { AttributeName: 'SK', AttributeType: 'S' },
      { AttributeName: QUIZ_LIST_INDEX.pk, AttributeType: 'S' },
      { AttributeName: QUIZ_LIST_INDEX.sk, AttributeType: 'S' },
    ],
    KeySchema: [
      { AttributeName: 'PK', KeyType: 'HASH' },
      { AttributeName: 'SK', KeyType: 'RANGE' },
    ],
    GlobalSecondaryIndexes: [
      {
        IndexName: QUIZ_LIST_INDEX.name,
        KeySchema: [
          { AttributeName: QUIZ_LIST_INDEX.pk, KeyType: 'HASH' },
          { AttributeName: QUIZ_LIST_INDEX.sk, KeyType: 'RANGE' },
        ],
        // Only what the list screen needs; the full quiz stays in the base table.
        Projection: {
          ProjectionType: 'INCLUDE',
          NonKeyAttributes: ['quizId', 'title', 'questionCount', 'createdAt', 'updatedAt'],
        },
      },
    ],
  };
}
