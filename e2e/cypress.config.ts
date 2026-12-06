import { defineConfig } from 'cypress';
import type { AnswerPayload } from '@xmas-quiz/shared';
import { answer, closePlayers, joinPlayers, reveals } from './src/players.ts';
import { ensureQuiz } from './src/quiz.ts';
import { discoverTarget, hostPassphrase, type Target } from './src/target.ts';

/**
 * The site under test is the only setting: CYPRESS_BASE_URL (CI passes the staging
 * CloudFront URL) or the local Vite dev server. Everything else is discovered from it.
 */
export default defineConfig({
  e2e: {
    baseUrl: process.env['CYPRESS_BASE_URL'] ?? 'http://localhost:5173',
    specPattern: 'cypress/e2e/**/*.cy.ts',
    supportFile: 'cypress/support/e2e.ts',
    video: false,
    screenshotOnRunFailure: true,
    defaultCommandTimeout: 15_000, // a cold Lambda plus a WebSocket round trip
    // A live environment over the internet: retry once in CI so one dropped packet doesn't
    // fail a deploy, but never locally, where a flaky test should be seen.
    retries: { runMode: 1, openMode: 0 },
    reporter: 'junit',
    reporterOptions: { mochaFile: '../reports/junit/e2e-[hash].xml', toConsole: false },

    setupNodeEvents(on, config) {
      // Tasks run in Node, outside the browser: they can open WebSockets and read
      // environment variables without exposing them to the page.
      let target: Target | undefined;
      const getTarget = async () => (target ??= await discoverTarget(config.baseUrl ?? ''));

      on('task', {
        async setUpHost(): Promise<{ hostKey: string; quizId: string }> {
          const t = await getTarget();
          const hostKey = hostPassphrase(t);
          return { hostKey, quizId: await ensureQuiz(t, hostKey) };
        },
        async joinPlayers({ joinCode, names }: { joinCode: string; names: string[] }) {
          return joinPlayers(await getTarget(), joinCode, names);
        },
        answer({
          questionIndex,
          answers,
        }: {
          questionIndex: number;
          answers: Record<string, AnswerPayload>;
        }) {
          return answer(questionIndex, answers);
        },
        reveals(questionIndex: number) {
          return reveals(questionIndex);
        },
        closePlayers,
      });
      return config;
    },
  },
});
