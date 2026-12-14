import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import {
  LIMITS,
  MEDIA_TYPES,
  mediaUrl,
  QuizInputSchema,
  type MediaKind,
  type QuizInput,
} from '@xmas-quiz/shared';
import { ApiRequestError } from '../../api/client.ts';
import { ErrorBanner, Page } from '../../components/common.tsx';
import { exampleQuiz } from '../../host/exampleQuiz.ts';
import { useServices } from '../../services.tsx';

/**
 * Editor state is deliberately looser than QuizInput (e.g. accepted answers as one string per
 * line) and only converted and validated — with the shared zod schema — on save.
 */
type DraftKind = 'multipleChoice' | 'freeText' | 'song';
const DRAFT_KINDS: readonly DraftKind[] = ['multipleChoice', 'freeText', 'song'];
const isDraftKind = (value: string): value is DraftKind =>
  (DRAFT_KINDS as readonly string[]).includes(value);

interface DraftQuestion {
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
interface DraftRound {
  title: string;
  questions: DraftQuestion[];
}
interface Draft {
  title: string;
  rounds: DraftRound[];
}

const blankQuestion = (): DraftQuestion => ({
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

const lines = (text: string) => text.split('\n').filter((line) => line.trim() !== '');
const blankDraft = (): Draft => ({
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
              choices: [...q.choices],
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

const ACCEPT: Record<MediaKind, string> = {
  image: Object.keys(MEDIA_TYPES.image).join(','),
  audio: Object.keys(MEDIA_TYPES.audio).join(','),
};
const NOUN: Record<MediaKind, string> = { image: 'picture', audio: 'clip' };

/** Upload button with a preview: the file goes straight to storage, the draft keeps its key. */
function MediaPicker({
  kind,
  label,
  title,
  mediaKey,
  onChange,
}: {
  kind: MediaKind;
  /** Identifies the question, for accessible names: "Round 1 question 2". */
  label: string;
  title: string;
  mediaKey: string | null;
  onChange: (key: string | null) => void;
}) {
  const { api, session } = useServices();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = `${label} ${NOUN[kind]}`;

  async function upload(file: File) {
    setError(null);
    setUploading(true);
    try {
      onChange(await api.uploadMedia(session.getHostKey() ?? '', file));
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Could not upload that file.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="field">
      <span className="field__label">{title}</span>
      {mediaKey ? (
        <div className="media-preview">
          {kind === 'image' ? (
            <img className="question-media" src={mediaUrl(mediaKey)} alt={name} />
          ) : (
            <audio controls src={mediaUrl(mediaKey)} aria-label={name} />
          )}
          <button type="button" className="link-button" onClick={() => onChange(null)}>
            Remove {NOUN[kind]}
          </button>
        </div>
      ) : (
        <input
          type="file"
          accept={ACCEPT[kind]}
          aria-label={name}
          disabled={uploading}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
          }}
        />
      )}
      {uploading ? <p className="small">Uploading…</p> : null}
      {error ? (
        <p className="small field__error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** "rounds.0.questions.2.prompt" → "Round 1, question 3: prompt" */
function describePath(path: readonly PropertyKey[]): string {
  const parts: string[] = [];
  for (let i = 0; i < path.length; i += 1) {
    const key = path[i];
    const next = path[i + 1];
    if (key === 'rounds' && typeof next === 'number') {
      parts.push(`Round ${next + 1}`);
      i += 1;
    } else if (key === 'questions' && typeof next === 'number') {
      parts.push(`question ${next + 1}`);
      i += 1;
    } else parts.push(String(key));
  }
  return parts.join(', ');
}

export function QuizEditorPage() {
  const { api, session } = useServices();
  const navigate = useNavigate();
  const hostKey = session.getHostKey();
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!hostKey) return <Navigate to="/host" replace />;

  // Small immutable-update helpers: React state must be replaced, not mutated.
  const updateRound = (ri: number, change: Partial<DraftRound>) =>
    setDraft((d) => ({
      ...d,
      rounds: d.rounds.map((r, i) => (i === ri ? { ...r, ...change } : r)),
    }));
  const updateQuestion = (ri: number, qi: number, change: Partial<DraftQuestion>) =>
    setDraft((d) => ({
      ...d,
      rounds: d.rounds.map((r, i) =>
        i === ri
          ? { ...r, questions: r.questions.map((q, j) => (j === qi ? { ...q, ...change } : q)) }
          : r,
      ),
    }));

  async function save() {
    setError(null);
    const parsed = QuizInputSchema.safeParse(fromDraft(draft));
    if (!parsed.success) {
      setProblems(
        parsed.error.issues.map(
          (issue) => `${describePath(issue.path) || 'Quiz'}: ${issue.message}`,
        ),
      );
      return;
    }
    setProblems([]);
    setSaving(true);
    try {
      await api.createQuiz(hostKey ?? '', parsed.data);
      void navigate('/host');
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Could not save the quiz.');
      setSaving(false);
    }
  }

  return (
    <Page title="New quiz">
      <div className="actions actions--inline">
        <button
          type="button"
          className="link-button"
          onClick={() => setDraft(toDraft(exampleQuiz))}
        >
          Load the example quiz
        </button>
        <Link to="/host" className="link-button">
          Cancel
        </Link>
      </div>

      <label className="field">
        <span className="field__label">Quiz title</span>
        <input
          className="field__input"
          value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
      </label>

      {draft.rounds.map((round, ri) => (
        <fieldset key={ri} className="round">
          <legend>Round {ri + 1}</legend>
          <label className="field">
            <span className="field__label">Round title</span>
            <input
              className="field__input"
              value={round.title}
              onChange={(e) => updateRound(ri, { title: e.target.value })}
            />
          </label>

          {round.questions.map((q, qi) => (
            <fieldset key={qi} className="question-editor">
              <legend>Question {qi + 1}</legend>
              <label className="field">
                <span className="field__label">Question</span>
                <input
                  className="field__input"
                  value={q.prompt}
                  onChange={(e) => updateQuestion(ri, qi, { prompt: e.target.value })}
                />
              </label>
              {q.kind === 'song' ? null : (
                <MediaPicker
                  kind="image"
                  title="GIF or picture (optional)"
                  label={`Round ${ri + 1} question ${qi + 1}`}
                  mediaKey={q.imageKey}
                  onChange={(imageKey) => updateQuestion(ri, qi, { imageKey })}
                />
              )}
              <label className="field">
                <span className="field__label">Type</span>
                <select
                  className="field__input"
                  value={q.kind}
                  onChange={(e) => {
                    const kind = isDraftKind(e.target.value) ? e.target.value : 'multipleChoice';
                    updateQuestion(ri, qi, {
                      kind,
                      // A song needs no wording of its own; offer the usual one.
                      ...(kind === 'song' && q.prompt.trim() === ''
                        ? { prompt: 'Name that tune!' }
                        : {}),
                    });
                  }}
                >
                  <option value="multipleChoice">Multiple choice</option>
                  <option value="freeText">Type the answer</option>
                  <option value="song">Name that tune</option>
                </select>
              </label>

              {q.kind === 'song' ? (
                <>
                  <MediaPicker
                    kind="audio"
                    title="Song clip (plays on the host screen)"
                    label={`Round ${ri + 1} question ${qi + 1}`}
                    mediaKey={q.audioKey}
                    onChange={(audioKey) => updateQuestion(ri, qi, { audioKey })}
                  />
                  <label className="field">
                    <span className="field__label">Accepted titles (one per line)</span>
                    <textarea
                      className="field__input"
                      rows={2}
                      value={q.acceptedTitles}
                      onChange={(e) => updateQuestion(ri, qi, { acceptedTitles: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">Accepted artists (one per line)</span>
                    <textarea
                      className="field__input"
                      rows={2}
                      value={q.acceptedArtists}
                      onChange={(e) => updateQuestion(ri, qi, { acceptedArtists: e.target.value })}
                    />
                  </label>
                </>
              ) : q.kind === 'multipleChoice' ? (
                <div role="group" aria-label={`Round ${ri + 1} question ${qi + 1} choices`}>
                  {q.choices.map((choice, ci) => (
                    <div key={ci} className="choice-editor">
                      <input
                        type="radio"
                        name={`correct-${ri}-${qi}`}
                        checked={q.correctIndex === ci}
                        onChange={() => updateQuestion(ri, qi, { correctIndex: ci })}
                        aria-label={`Choice ${ci + 1} is correct`}
                      />
                      <input
                        className="field__input"
                        value={choice}
                        placeholder={`Choice ${ci + 1}`}
                        aria-label={`Choice ${ci + 1}`}
                        onChange={(e) =>
                          updateQuestion(ri, qi, {
                            choices: q.choices.map((c, k) => (k === ci ? e.target.value : c)),
                          })
                        }
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <label className="field">
                  <span className="field__label">Accepted answers (one per line)</span>
                  <textarea
                    className="field__input"
                    rows={3}
                    value={q.acceptedAnswers}
                    onChange={(e) => updateQuestion(ri, qi, { acceptedAnswers: e.target.value })}
                  />
                </label>
              )}

              <label className="field field--narrow">
                <span className="field__label">Seconds to answer</span>
                <input
                  className="field__input"
                  type="number"
                  min={LIMITS.timeLimitMinSeconds}
                  max={LIMITS.timeLimitMaxSeconds}
                  value={q.timeLimitSeconds}
                  onChange={(e) =>
                    updateQuestion(ri, qi, { timeLimitSeconds: Number(e.target.value) })
                  }
                />
              </label>
              <button
                type="button"
                className="link-button"
                disabled={round.questions.length === 1}
                onClick={() =>
                  updateRound(ri, { questions: round.questions.filter((_, j) => j !== qi) })
                }
              >
                Remove question
              </button>
            </fieldset>
          ))}

          <div className="actions actions--inline">
            <button
              type="button"
              className="button"
              onClick={() => updateRound(ri, { questions: [...round.questions, blankQuestion()] })}
            >
              Add question
            </button>
            <button
              type="button"
              className="link-button"
              disabled={draft.rounds.length === 1}
              onClick={() =>
                setDraft({ ...draft, rounds: draft.rounds.filter((_, i) => i !== ri) })
              }
            >
              Remove round
            </button>
          </div>
        </fieldset>
      ))}

      <button
        type="button"
        className="button"
        onClick={() =>
          setDraft({
            ...draft,
            rounds: [
              ...draft.rounds,
              { title: `Round ${draft.rounds.length + 1}`, questions: [blankQuestion()] },
            ],
          })
        }
      >
        Add round
      </button>

      {problems.length > 0 ? (
        <div className="banner banner--error" role="alert">
          <p>Please fix:</p>
          <ul>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {error ? <ErrorBanner message={error} /> : null}

      <button
        type="button"
        className="button button--primary"
        disabled={saving}
        onClick={() => {
          void save();
        }}
      >
        {saving ? 'Saving…' : 'Save quiz'}
      </button>
    </Page>
  );
}
