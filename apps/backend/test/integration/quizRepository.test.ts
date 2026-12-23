import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { QuizRepository } from '../../src/data/quizRepository.ts';
import { sampleQuiz } from '../fixtures.ts';
import { createTestTable, type TestTable } from './support/dynamoLocal.ts';

let table: TestTable;
let quizzes: QuizRepository;

beforeAll(async () => {
  table = await createTestTable();
  quizzes = new QuizRepository(table.db, table.tableName);
});
afterAll(() => table.drop());

describe('QuizRepository', () => {
  it('creates and reads back a whole quiz (AP1, AP2)', async () => {
    const created = await quizzes.create('quiz-1', sampleQuiz, 1_000);
    expect(created.ok).toBe(true);

    const quiz = await quizzes.get('quiz-1');
    expect(quiz).toMatchObject({ quizId: 'quiz-1', title: sampleQuiz.title, questionCount: 3 });
    expect(quiz?.quiz).toEqual(sampleQuiz);
  });

  it('refuses to overwrite an existing quiz id', async () => {
    await quizzes.create('quiz-dup', sampleQuiz, 1_000);
    expect(await quizzes.create('quiz-dup', sampleQuiz, 2_000)).toEqual({
      ok: false,
      error: 'EXISTS',
    });
  });

  it('replaces the content of a quiz and keeps its place in the list (AP1)', async () => {
    await quizzes.create('edit-me', sampleQuiz, 2_000);
    await quizzes.create('made-later', sampleQuiz, 3_000);
    const changed = { title: 'Edited', rounds: sampleQuiz.rounds.slice(0, 1) };

    const updated = await quizzes.update('edit-me', changed, 4_000);

    const expected = {
      quizId: 'edit-me',
      title: 'Edited',
      questionCount: changed.rounds[0]?.questions.length,
      createdAt: 2_000,
      updatedAt: 4_000,
    };
    expect(updated).toEqual({ ok: true, value: { ...expected, quiz: changed } });
    expect(await quizzes.get('edit-me')).toEqual({ ...expected, quiz: changed });
    const list = await quizzes.list();
    expect(list).toContainEqual(expected);
    const ids = list.map((q) => q.quizId);
    expect(ids.indexOf('made-later')).toBeLessThan(ids.indexOf('edit-me'));
  });

  it('does not create a quiz when updating an unknown id', async () => {
    expect(await quizzes.update('ghost', sampleQuiz, 1_000)).toEqual({
      ok: false,
      error: 'NOT_FOUND',
    });
    expect(await quizzes.get('ghost')).toBeNull();
  });

  it('returns null for an unknown quiz', async () => {
    expect(await quizzes.get('nope')).toBeNull();
  });

  it('lists summaries newest first via the QuizList GSI (AP3)', async () => {
    await quizzes.create('older', { ...sampleQuiz, title: 'Older' }, 5_000);
    await quizzes.create('newer', { ...sampleQuiz, title: 'Newer' }, 9_000);

    const list = await quizzes.list();
    const titles = list.map((q) => q.title);
    expect(titles.indexOf('Newer')).toBeLessThan(titles.indexOf('Older'));
    // The index projects summaries only — the full quiz body isn't copied into the GSI.
    expect(list[0]).not.toHaveProperty('quiz');
  });
});
