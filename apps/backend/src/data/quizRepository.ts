import {
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import type { QuizInput } from '@xmas-quiz/shared';
import { err, ok, type Result } from '../domain/result.ts';
import { isConditionalCheckFailed } from './dynamo.ts';
import {
  QuizItemSchema,
  QuizSummarySchema,
  parseItem,
  type QuizItem,
  type QuizSummary,
} from './items.ts';
import { QUIZ_LIST_INDEX, keys } from './keys.ts';

const LIST_LIMIT = 50;

export class QuizRepository {
  constructor(
    private readonly db: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  /** AP1. Fails if the id already exists (ids are random UUIDs, so this guards bugs only). */
  async create(quizId: string, quiz: QuizInput, now: number): Promise<Result<QuizItem, 'EXISTS'>> {
    const item: QuizItem = {
      quizId,
      title: quiz.title,
      questionCount: countQuestions(quiz),
      createdAt: now,
      updatedAt: now,
      quiz,
    };
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.tableName,
          Item: {
            ...keys.quiz(quizId),
            type: 'QUIZ',
            ...item,
            [QUIZ_LIST_INDEX.pk]: QUIZ_LIST_INDEX.pkValue,
            // ISO-ish sortable timestamp + id so two quizzes created in the same ms still sort.
            [QUIZ_LIST_INDEX.sk]: `${String(now).padStart(15, '0')}#${quizId}`,
          },
          ConditionExpression: 'attribute_not_exists(PK)',
        }),
      );
      return ok(item);
    } catch (error) {
      if (isConditionalCheckFailed(error)) return err('EXISTS');
      throw error;
    }
  }

  /**
   * AP1. Replaces the content of an existing quiz. `createdAt` and the QuizList sort key stay as
   * they are, so an edited quiz keeps its place in the list. Games already created are not
   * affected: each one plays from its own snapshot.
   */
  async update(
    quizId: string,
    quiz: QuizInput,
    now: number,
  ): Promise<Result<QuizItem, 'NOT_FOUND'>> {
    try {
      const { Attributes } = await this.db.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: keys.quiz(quizId),
          UpdateExpression:
            'SET #title = :title, #questionCount = :questionCount, #updatedAt = :now, #quiz = :quiz',
          // Without this, UpdateItem would create a half-formed item for an unknown id.
          ConditionExpression: 'attribute_exists(PK)',
          ExpressionAttributeNames: {
            '#title': 'title',
            '#questionCount': 'questionCount',
            '#updatedAt': 'updatedAt',
            '#quiz': 'quiz',
          },
          ExpressionAttributeValues: {
            ':title': quiz.title,
            ':questionCount': countQuestions(quiz),
            ':now': now,
            ':quiz': quiz,
          },
          ReturnValues: 'ALL_NEW',
        }),
      );
      return ok(parseItem(QuizItemSchema, Attributes, 'quiz'));
    } catch (error) {
      if (isConditionalCheckFailed(error)) return err('NOT_FOUND');
      throw error;
    }
  }

  /** AP2. */
  async get(quizId: string): Promise<QuizItem | null> {
    const { Item } = await this.db.send(
      new GetCommand({ TableName: this.tableName, Key: keys.quiz(quizId) }),
    );
    return Item ? parseItem(QuizItemSchema, Item, 'quiz') : null;
  }

  /** AP3: newest first, via the sparse QuizList GSI (eventually consistent, which is fine here). */
  async list(): Promise<QuizSummary[]> {
    const { Items = [] } = await this.db.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: QUIZ_LIST_INDEX.name,
        KeyConditionExpression: '#pk = :pk',
        ExpressionAttributeNames: { '#pk': QUIZ_LIST_INDEX.pk },
        ExpressionAttributeValues: { ':pk': QUIZ_LIST_INDEX.pkValue },
        ScanIndexForward: false,
        Limit: LIST_LIMIT,
      }),
    );
    return Items.map((item) => parseItem(QuizSummarySchema, item, 'quiz summary'));
  }
}

export function countQuestions(quiz: Pick<QuizInput, 'rounds'>): number {
  return quiz.rounds.reduce((total, round) => total + round.questions.length, 0);
}
