import type { QuizInput } from '@xmas-quiz/shared';

/** A small two-round quiz used across tests: questions 0–1 in round 0, question 2 in round 1. */
export const sampleQuiz: QuizInput = {
  title: 'Family Christmas Quiz',
  rounds: [
    {
      title: 'Christmas Films',
      questions: [
        {
          kind: 'multipleChoice',
          prompt: 'Which reindeer has a red nose?',
          choices: ['Dasher', 'Rudolph', 'Blitzen'],
          correctIndex: 1,
          timeLimitSeconds: 20,
        },
        {
          kind: 'freeText',
          prompt: 'Who wrote A Christmas Carol?',
          acceptedAnswers: ['Charles Dickens', 'Dickens'],
          timeLimitSeconds: 30,
        },
      ],
    },
    {
      title: 'Music',
      questions: [
        {
          kind: 'multipleChoice',
          prompt: 'Who sang "Last Christmas"?',
          choices: ['Wham!', 'Slade', 'Wizzard', 'Mariah Carey'],
          correctIndex: 0,
          timeLimitSeconds: 15,
        },
      ],
    },
  ],
};
