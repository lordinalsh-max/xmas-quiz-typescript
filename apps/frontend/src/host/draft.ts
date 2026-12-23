import { LIMITS, type QuizInput } from '@xmas-quiz/shared';

/**
 * Editor state is deliberately looser than QuizInput (e.g. accepted answers as one string per
 * line) and only converted and validated — with the shared zod schema — on save.
 */
export type DraftKind = 'multipleChoice' | 'freeText' | 'song';
const DRAFT_KINDS: readonly DraftKind[] = ['multipleChoice', 'freeText', 'song'];
export const isDraftKind = (value: string): value is DraftKind =>
  (DRAFT_KINDS as readonly string[]).includes(value);

export interface DraftQuestion {
  kind: DraftKind;
  prompt: string;
  choices: string[];
  correctIndex: number;
  acceptedAnswers: string; // one per line
  /** Uploaded GIF/picture shown with the question, e.g. "which film is this?". */
  imageKey: string | null;
  /** Song questions: the uploaded clip and the accepted titles/artists, one per line. */
  audioKey: string | null;
  acceptedTitles: string;
  acceptedArtists: string;
  timeLimitSeconds: number;
}
export interface DraftRound {
  title: string;
  questions: DraftQuestion[];
}
export interface Draft {
  title: string;
  rounds: DraftRound[];
}

export const blankQuestion = (): DraftQuestion => ({
  kind: 'multipleChoice',
  prompt: '',
  choices: ['', '', '', ''],
  correctIndex: 0,
  acceptedAnswers: '',
  imageKey: null,
  audioKey: null,
  acceptedTitles: '',
  acceptedArtists: '',
  timeLimitSeconds: LIMITS.defaultTimeLimitSeconds,
});

export const lines = (text: string) => text.split('\n').filter((line) => line.trim() !== '');
export const blankDraft = (): Draft => ({
  title: '',
  rounds: [{ title: 'Round 1', questions: [blankQuestion()] }],
});

export function toDraft(quiz: QuizInput): Draft {
  return {
    title: quiz.title,
    rounds: quiz.rounds.map((r) => ({
      title: r.title,
      questions: r.questions.map((q): DraftQuestion => {
        const common = {
          ...blankQuestion(),
          kind: q.kind,
          prompt: q.prompt,
          timeLimitSeconds: q.timeLimitSeconds,
        };
        switch (q.kind) {
          case 'multipleChoice':
            return {
              ...common,
              // Keep the usual number of boxes, so a choice can be added to a question saved
              // with fewer. Boxes left blank are dropped again on save.
              choices: [...q.choices, ...common.choices.slice(q.choices.length)],
              correctIndex: q.correctIndex,
              imageKey: q.image?.key ?? null,
            };
          case 'freeText':
            return {
              ...common,
              acceptedAnswers: q.acceptedAnswers.join('\n'),
              imageKey: q.image?.key ?? null,
            };
          case 'song':
            return {
              ...common,
              audioKey: q.audio.key,
              acceptedTitles: q.acceptedTitles.join('\n'),
              acceptedArtists: q.acceptedArtists.join('\n'),
            };
        }
      }),
    })),
  };
}

export function fromDraft(draft: Draft): unknown {
  return {
    title: draft.title,
    rounds: draft.rounds.map((r) => ({
      title: r.title,
      questions: r.questions.map((q) => {
        const common = { kind: q.kind, prompt: q.prompt, timeLimitSeconds: q.timeLimitSeconds };
        switch (q.kind) {
          case 'multipleChoice':
            return {
              ...common,
              choices: q.choices.filter((c) => c.trim() !== ''),
              correctIndex: q.correctIndex,
              ...imageOf(q),
            };
          case 'freeText':
            return { ...common, acceptedAnswers: lines(q.acceptedAnswers), ...imageOf(q) };
          case 'song':
            return {
              ...common,
              // Missing clip: send nothing so the schema reports "audio: required".
              ...(q.audioKey === null ? {} : { audio: { key: q.audioKey } }),
              acceptedTitles: lines(q.acceptedTitles),
              acceptedArtists: lines(q.acceptedArtists),
            };
        }
      }),
    })),
  };
}

/** `{ image: { key } }` when the question has one, otherwise nothing (no `image: undefined`). */
function imageOf(q: DraftQuestion) {
  return q.imageKey === null ? {} : { image: { key: q.imageKey } };
}

/** A question nobody has started on yet (as added by "Add question"). */
export function isBlankQuestion(q: DraftQuestion): boolean {
  return JSON.stringify(q) === JSON.stringify(blankQuestion());
}

/** The answers a question is marked against, for suggesting matching library entries. */
export function answersOf(q: DraftQuestion): string[] {
  switch (q.kind) {
    case 'multipleChoice':
      return [q.choices[q.correctIndex] ?? ''];
    case 'freeText':
      return lines(q.acceptedAnswers);
    case 'song':
      return lines(q.acceptedTitles);
  }
}
