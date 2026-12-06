import type { QuizInput } from '@xmas-quiz/shared';

/** A starter quiz the host can load into the editor and adapt. */
export const exampleQuiz: QuizInput = {
  title: 'Family Christmas Quiz',
  rounds: [
    {
      title: 'Christmas Films',
      questions: [
        {
          kind: 'multipleChoice',
          prompt: 'In Home Alone, where are the McCallisters flying to?',
          choices: ['Paris', 'Rome', 'New York', 'Florida'],
          correctIndex: 0,
          timeLimitSeconds: 20,
        },
        {
          kind: 'multipleChoice',
          prompt: 'Who wrote A Christmas Carol?',
          choices: ['Charles Dickens', 'Jane Austen', 'Roald Dahl', 'Lewis Carroll'],
          correctIndex: 0,
          timeLimitSeconds: 20,
        },
        {
          kind: 'freeText',
          prompt: 'What is the name of the snowman in Frozen?',
          acceptedAnswers: ['Olaf'],
          timeLimitSeconds: 30,
        },
      ],
    },
    {
      title: 'Christmas Music',
      questions: [
        {
          kind: 'multipleChoice',
          prompt: 'Which band sang "Fairytale of New York" with Kirsty MacColl?',
          choices: ['The Pogues', 'Slade', 'Wizzard', 'Wham!'],
          correctIndex: 0,
          timeLimitSeconds: 20,
        },
        {
          kind: 'freeText',
          prompt: 'In "The Twelve Days of Christmas", how many lords are a-leaping?',
          acceptedAnswers: ['10', 'Ten'],
          timeLimitSeconds: 25,
        },
      ],
    },
    {
      title: 'General Knowledge',
      questions: [
        {
          kind: 'multipleChoice',
          prompt: 'Which country started the tradition of the Christmas tree?',
          choices: ['Germany', 'England', 'Norway', 'Canada'],
          correctIndex: 0,
          timeLimitSeconds: 20,
        },
        {
          kind: 'freeText',
          prompt: 'Which reindeer has a red nose?',
          acceptedAnswers: ['Rudolph', 'Rudolf'],
          timeLimitSeconds: 20,
        },
      ],
    },
  ],
};
