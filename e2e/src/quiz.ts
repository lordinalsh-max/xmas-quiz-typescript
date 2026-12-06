import type { QuizInput, QuizSummaryResponse } from '@xmas-quiz/shared';
import type { Target } from './target.ts';

/**
 * The quiz the e2e test plays. It is found by title and only created when missing, so
 * repeated runs against staging don't pile up quizzes (the API has no delete).
 */
export const E2E_QUIZ_TITLE = 'E2E test quiz (automated)';

export const e2eQuiz = {
  title: E2E_QUIZ_TITLE,
  rounds: [
    {
      title: 'Test round',
      questions: [
        {
          kind: 'multipleChoice',
          prompt: 'Which reindeer has a red nose?',
          choices: ['Dasher', 'Rudolph', 'Comet', 'Cupid'],
          correctIndex: 1,
          timeLimitSeconds: 60,
        },
        {
          kind: 'freeText',
          prompt: 'What do you build out of snow?',
          acceptedAnswers: ['Snowman'],
          timeLimitSeconds: 60,
        },
      ],
    },
  ],
} satisfies QuizInput;

export async function ensureQuiz(target: Target, hostKey: string): Promise<string> {
  const headers = { 'x-host-key': hostKey, 'content-type': 'application/json' };
  const list = await fetch(`${target.httpApiUrl}/quizzes`, { headers });
  if (!list.ok) throw new Error(`GET /quizzes returned ${list.status}`);
  const { quizzes } = (await list.json()) as { quizzes: QuizSummaryResponse[] };
  const existing = quizzes.find((q) => q.title === E2E_QUIZ_TITLE);
  if (existing) return existing.quizId;

  const created = await fetch(`${target.httpApiUrl}/quizzes`, {
    method: 'POST',
    headers,
    body: JSON.stringify(e2eQuiz),
  });
  if (!created.ok) throw new Error(`POST /quizzes returned ${created.status}`);
  return ((await created.json()) as { quizId: string }).quizId;
}
