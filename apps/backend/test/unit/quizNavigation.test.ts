import { describe, expect, it } from 'vitest';
import { questionAt, toPublicQuestion } from '../../src/domain/quizNavigation.ts';
import { sampleQuiz } from '../fixtures.ts';

describe('questionAt', () => {
  it.each([
    [0, 0, 'Which reindeer has a red nose?'],
    [1, 0, 'Who wrote A Christmas Carol?'],
    [2, 1, 'Who sang "Last Christmas"?'],
  ])('global index %i is in round %i', (index, roundIndex, prompt) => {
    expect(questionAt(sampleQuiz, index)).toMatchObject({
      index,
      roundIndex,
      question: { prompt },
    });
  });

  it.each([-1, 3, 1.5, Number.NaN])('returns null for %d', (index) => {
    expect(questionAt(sampleQuiz, index)).toBeNull();
  });
});

describe('toPublicQuestion', () => {
  it('never includes the correct answer of a multiple-choice question', () => {
    const entry = questionAt(sampleQuiz, 0);
    if (!entry) throw new Error('fixture');
    const pub = toPublicQuestion(entry);
    expect(pub).toEqual({
      kind: 'multipleChoice',
      index: 0,
      roundIndex: 0,
      roundTitle: 'Christmas Films',
      prompt: 'Which reindeer has a red nose?',
      timeLimitSeconds: 20,
      choices: ['Dasher', 'Rudolph', 'Blitzen'],
    });
    expect(JSON.stringify(pub)).not.toContain('correctIndex');
  });

  it('never includes accepted answers of a free-text question', () => {
    const entry = questionAt(sampleQuiz, 1);
    if (!entry) throw new Error('fixture');
    const json = JSON.stringify(toPublicQuestion(entry));
    expect(json).not.toContain('Dickens');
    expect(json).not.toContain('acceptedAnswers');
  });

  it('turns an image key into a same-origin URL', () => {
    const entry = questionAt(
      {
        rounds: [
          {
            title: 'Films',
            questions: [
              {
                kind: 'freeText',
                prompt: 'Which film is this?',
                acceptedAnswers: ['Elf'],
                image: { key: 'media/abc.gif' },
                timeLimitSeconds: 20,
              },
            ],
          },
        ],
      },
      0,
    );
    if (!entry) throw new Error('fixture');
    expect(toPublicQuestion(entry)).toMatchObject({ image: { url: '/media/abc.gif' } });
  });
});
