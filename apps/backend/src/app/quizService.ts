import { z } from 'zod';
import { QuizInputSchema } from '@xmas-quiz/shared';
import type { QuizItem, QuizSummary } from '../data/items.ts';
import { err, ok, type Result } from '../domain/result.ts';
import type { AppDeps } from './deps.ts';

export interface ValidationFailure {
  readonly code: 'VALIDATION';
  readonly message: string;
}

export type UpdateQuizError = ValidationFailure | { readonly code: 'NOT_FOUND' };

export class QuizService {
  constructor(private readonly deps: Pick<AppDeps, 'quizzes' | 'ids' | 'clock'>) {}

  /** Validates untrusted JSON with the shared schema, then stores it. */
  async create(body: unknown): Promise<Result<QuizSummary, ValidationFailure>> {
    const parsed = QuizInputSchema.safeParse(body);
    if (!parsed.success) {
      return err({ code: 'VALIDATION', message: z.prettifyError(parsed.error) });
    }
    const created = await this.deps.quizzes.create(
      this.deps.ids.uuid(),
      parsed.data,
      this.deps.clock.now(),
    );
    if (!created.ok) throw new Error('Quiz id collision'); // random UUIDs: should never happen
    const { quiz, ...summary } = created.value;
    return ok(summary);
  }

  /** Replaces a whole quiz, validated exactly as on create. */
  async update(quizId: string, body: unknown): Promise<Result<QuizSummary, UpdateQuizError>> {
    const parsed = QuizInputSchema.safeParse(body);
    if (!parsed.success) {
      return err({ code: 'VALIDATION', message: z.prettifyError(parsed.error) });
    }
    const updated = await this.deps.quizzes.update(quizId, parsed.data, this.deps.clock.now());
    if (!updated.ok) return err({ code: updated.error });
    const { quiz, ...summary } = updated.value;
    return ok(summary);
  }

  get(quizId: string): Promise<QuizItem | null> {
    return this.deps.quizzes.get(quizId);
  }

  list(): Promise<QuizSummary[]> {
    return this.deps.quizzes.list();
  }
}
