import {
  DeleteCommand,
  PutCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import type { LibraryEntry } from '@xmas-quiz/shared';
import { LibraryEntryItemSchema, parseItem } from './items.ts';
import { LIBRARY_PK, keys } from './keys.ts';

/** The media library index (ADR 0015). The files themselves are in the media bucket. */
export class LibraryRepository {
  constructor(
    private readonly db: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  /** AP17. Overwrites an entry with the same folder and name: re-uploading replaces it. */
  async put(folderKey: string, nameKey: string, entry: LibraryEntry): Promise<void> {
    await this.db.send(
      new PutCommand({
        TableName: this.tableName,
        Item: { ...keys.libraryEntry(folderKey, nameKey), type: 'LIBRARY_ENTRY', ...entry },
      }),
    );
  }

  /** AP16. Every entry, sorted by folder then name; follows pagination to the end. */
  async list(): Promise<LibraryEntry[]> {
    const entries: LibraryEntry[] = [];
    let startKey: Record<string, unknown> | undefined;
    do {
      const page = await this.db.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: 'PK = :pk',
          ExpressionAttributeValues: { ':pk': LIBRARY_PK },
          ExclusiveStartKey: startKey,
        }),
      );
      for (const item of page.Items ?? []) {
        entries.push(parseItem(LibraryEntryItemSchema, item, 'library entry'));
      }
      startKey = page.LastEvaluatedKey;
    } while (startKey);
    return entries;
  }

  /** AP17. Removes the index entry only: quizzes already using the file keep working. */
  async delete(folderKey: string, nameKey: string): Promise<void> {
    await this.db.send(
      new DeleteCommand({ TableName: this.tableName, Key: keys.libraryEntry(folderKey, nameKey) }),
    );
  }
}
