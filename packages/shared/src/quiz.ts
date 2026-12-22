import { z } from 'zod';
import { AudioRefSchema, ImageRefSchema } from './media.ts';

/**
 * Quiz authoring schema — validated at the API boundary (create/update quiz) and reused by the
 * frontend editor so both sides agree on the rules.
 *
 * `z.discriminatedUnion('kind', …)` is zod's version of a tagged union: it reads `kind` first and
 * then validates against exactly one branch, which gives precise error messages.
 */

export const LIMITS = {
  textMax: 300,
  answerMax: 100,
  choicesMin: 2,
  choicesMax: 6,
  acceptedAnswersMax: 10,
  questionsPerRoundMax: 50,
  roundsMax: 10,
  questionsTotalMax: 100,
  timeLimitMinSeconds: 5,
  timeLimitMaxSeconds: 120,
  defaultTimeLimitSeconds: 20,
} as const;

const Text = z.string().trim().min(1, 'Required').max(LIMITS.textMax);
const ShortText = z.string().trim().min(1, 'Required').max(LIMITS.answerMax);

const TimeLimitSeconds = z
  .number()
  .int()
  .min(LIMITS.timeLimitMinSeconds)
  .max(LIMITS.timeLimitMaxSeconds)
  .default(LIMITS.defaultTimeLimitSeconds);

export const MultipleChoiceQuestionSchema = z
  .object({
    kind: z.literal('multipleChoice'),
    prompt: Text,
    choices: z.array(ShortText).min(LIMITS.choicesMin).max(LIMITS.choicesMax),
    correctIndex: z.number().int().nonnegative(),
    /** Optional picture or GIF shown above the question ("which film is this?"). */
    image: ImageRefSchema.optional(),
    timeLimitSeconds: TimeLimitSeconds,
  })
  // Cross-field rule: zod's `refine` runs after the shape is valid.
  .refine((q) => q.correctIndex < q.choices.length, {
    error: 'correctIndex must point at one of the choices',
    path: ['correctIndex'],
  });

export const FreeTextQuestionSchema = z.object({
  kind: z.literal('freeText'),
  prompt: Text,
  acceptedAnswers: z.array(ShortText).min(1).max(LIMITS.acceptedAnswersMax),
  image: ImageRefSchema.optional(),
  timeLimitSeconds: TimeLimitSeconds,
});

/**
 * "Name that tune": a clip plays on the host's screen and players type the title and the
 * artist. Each is marked on its own against its accepted answers, for half the points each.
 */
export const SongQuestionSchema = z.object({
  kind: z.literal('song'),
  prompt: Text.default('Name that tune!'),
  audio: AudioRefSchema,
  acceptedTitles: z.array(ShortText).min(1).max(LIMITS.acceptedAnswersMax),
  acceptedArtists: z.array(ShortText).min(1).max(LIMITS.acceptedAnswersMax),
  timeLimitSeconds: TimeLimitSeconds,
});

export const QuestionSchema = z.discriminatedUnion('kind', [
  MultipleChoiceQuestionSchema,
  FreeTextQuestionSchema,
  SongQuestionSchema,
]);

export const RoundSchema = z.object({
  title: Text,
  questions: z.array(QuestionSchema).min(1).max(LIMITS.questionsPerRoundMax),
});

export const QuizInputSchema = z
  .object({
    title: Text,
    rounds: z.array(RoundSchema).min(1).max(LIMITS.roundsMax),
  })
  .refine(
    (quiz) =>
      quiz.rounds.reduce((total, round) => total + round.questions.length, 0) <=
      LIMITS.questionsTotalMax,
    { error: `A quiz can have at most ${LIMITS.questionsTotalMax} questions`, path: ['rounds'] },
  );

/** `z.output` is the type *after* defaults/transforms run (so timeLimitSeconds is always set). */
export type MultipleChoiceQuestion = z.output<typeof MultipleChoiceQuestionSchema>;
export type FreeTextQuestion = z.output<typeof FreeTextQuestionSchema>;
export type SongQuestion = z.output<typeof SongQuestionSchema>;
export type Question = z.output<typeof QuestionSchema>;
export type Round = z.output<typeof RoundSchema>;
export type QuizInput = z.output<typeof QuizInputSchema>;

/** A media file as players receive it: a ready-to-use same-origin URL. */
export interface PublicMedia {
  readonly url: string;
}

/**
 * A question as sent over the WebSocket — never includes the answer. The quizmaster reads the
 * question aloud, so `prompt` and `audio` are only ever sent to the host (ADR 0016).
 */
export type PublicQuestion =
  | {
      readonly kind: 'multipleChoice';
      readonly index: number;
      readonly roundIndex: number;
      readonly roundTitle: string;
      /** Host only. */
      readonly prompt?: string;
      readonly choices: readonly string[];
      readonly image?: PublicMedia;
      readonly timeLimitSeconds: number;
    }
  | {
      readonly kind: 'freeText';
      readonly index: number;
      readonly roundIndex: number;
      readonly roundTitle: string;
      /** Host only. */
      readonly prompt?: string;
      readonly image?: PublicMedia;
      readonly timeLimitSeconds: number;
    }
  | {
      readonly kind: 'song';
      readonly index: number;
      readonly roundIndex: number;
      readonly roundTitle: string;
      /** Host only. */
      readonly prompt?: string;
      /** Host only: the clip plays there; phones show the two answer boxes. */
      readonly audio?: PublicMedia;
      readonly timeLimitSeconds: number;
    };
