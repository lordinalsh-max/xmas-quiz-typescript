import { DynamoDBClient, type DynamoDBClientConfig } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

/**
 * Creates the low-level client. `endpoint` is set only for DynamoDB Local; in Lambda the SDK
 * resolves the regional endpoint and credentials itself.
 */
export function createDynamoClient(
  options: { endpoint?: string | undefined } = {},
): DynamoDBClient {
  const config: DynamoDBClientConfig = {};
  if (options.endpoint) {
    config.endpoint = options.endpoint;
    // DynamoDB Local accepts any credentials; set dummies so tests never need real AWS ones.
    config.region = process.env['AWS_REGION'] ?? 'eu-west-2';
    config.credentials = { accessKeyId: 'local', secretAccessKey: 'local' };
  }
  return new DynamoDBClient(config);
}

/** Wraps a client in the DocumentClient (native JS values instead of AttributeValue maps). */
export function toDocumentClient(client: DynamoDBClient): DynamoDBDocumentClient {
  return DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });
}

/** True if the error is DynamoDB rejecting a single conditional write. */
export function isConditionalCheckFailed(error: unknown): boolean {
  return error instanceof Error && error.name === 'ConditionalCheckFailedException';
}

/**
 * For a cancelled transaction, the reason code of each item in request order
 * ('None' for items that were fine, 'ConditionalCheckFailed' for the culprit), or null if the
 * error is not a transaction cancellation.
 */
export function transactionCancellationCodes(error: unknown): (string | undefined)[] | null {
  if (!(error instanceof Error) || error.name !== 'TransactionCanceledException') return null;
  const reasons: unknown = (error as { CancellationReasons?: unknown }).CancellationReasons;
  if (!Array.isArray(reasons)) return [];
  return reasons.map((reason: unknown) =>
    typeof reason === 'object' &&
    reason !== null &&
    'Code' in reason &&
    typeof reason.Code === 'string'
      ? reason.Code
      : undefined,
  );
}
