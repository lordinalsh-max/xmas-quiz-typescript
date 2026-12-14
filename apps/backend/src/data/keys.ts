/**
 * Single-table key design (see ADR 0001 and docs/plan.md). Every key string is built here and
 * nowhere else, so a typo can't silently create a new "entity type".
 */

const pad3 = (n: number) => String(n).padStart(3, '0');

export interface Key {
  readonly PK: string;
  readonly SK: string;
}

export const keys = {
  /** A whole quiz (rounds + questions) in one item: it is always read and written whole. */
  quiz: (quizId: string): Key => ({ PK: `QUIZ#${quizId}`, SK: 'QUIZ' }),
  /** Join code → game. Written with attribute_not_exists, so codes are unique. */
  joinCode: (code: string): Key => ({ PK: `CODE#${code}`, SK: 'CODE' }),
  gameMeta: (gameId: string): Key => ({ PK: `GAME#${gameId}`, SK: 'META' }),
  /** Frozen copy of the quiz taken at game creation. Immutable, so it is safe to cache. */
  gameSnapshot: (gameId: string): Key => ({ PK: `GAME#${gameId}`, SK: 'SNAPSHOT' }),
  player: (gameId: string, playerId: string): Key => ({
    PK: `GAME#${gameId}`,
    SK: `PLAYER#${playerId}`,
  }),
  /** Uniqueness lock for a display name within one game. */
  playerName: (gameId: string, nameKey: string): Key => ({
    PK: `GAME#${gameId}`,
    SK: `NAME#${nameKey}`,
  }),
  answer: (gameId: string, questionIndex: number, playerId: string): Key => ({
    PK: `GAME#${gameId}`,
    SK: `ANSWER#${pad3(questionIndex)}#${playerId}`,
  }),
  /** Connection inside the game partition: what broadcasts query. */
  gameConnection: (gameId: string, connectionId: string): Key => ({
    PK: `GAME#${gameId}`,
    SK: `CONN#${connectionId}`,
  }),
  /**
   * Connection lookup item: connectionId → game. A main-table item rather than a GSI because
   * GSIs are eventually consistent and a client sends `sync` immediately after connecting.
   */
  connection: (connectionId: string): Key => ({ PK: `CONN#${connectionId}`, SK: 'CONN' }),
  /**
   * One media-library entry. All entries share one partition (a family library is hundreds of
   * items, far below a partition's limits) and sort by folder, then name. The key parts are
   * normalised (see libraryService), so "home alone" and "Home Alone" are the same entry.
   */
  libraryEntry: (folderKey: string, nameKey: string): Key => ({
    PK: LIBRARY_PK,
    SK: `ENTRY#${folderKey}#${nameKey}`,
  }),
} as const;

export const LIBRARY_PK = 'LIBRARY';

export const gamePk = (gameId: string): string => `GAME#${gameId}`;

export const skPrefix = {
  player: 'PLAYER#',
  connection: 'CONN#',
  answersFor: (questionIndex: number): string => `ANSWER#${pad3(questionIndex)}#`,
} as const;

/** Dedicated, sparse GSI: only quiz items carry these attributes. */
export const QUIZ_LIST_INDEX = {
  name: 'QuizList',
  pk: 'quizListPk',
  sk: 'quizListSk',
  pkValue: 'QUIZ',
} as const;

export const TTL_ATTRIBUTE = 'expiresAt';
