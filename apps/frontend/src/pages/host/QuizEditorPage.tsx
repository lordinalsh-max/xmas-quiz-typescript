import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { LIMITS, QuizInputSchema, type QuizInput } from '@xmas-quiz/shared';
import { ApiRequestError } from '../../api/client.ts';
import { ErrorBanner, Page } from '../../components/common.tsx';
import {
  answersOf,
  blankDraft,
  blankQuestion,
  fromDraft,
  isBlankQuestion,
  isDraftKind,
  toDraft,
  type Draft,
  type DraftQuestion,
  type DraftRound,
} from '../../host/draft.ts';
import { exampleQuiz } from '../../host/exampleQuiz.ts';
import { useLibrary } from '../../host/useLibrary.ts';
import { useServices } from '../../services.tsx';
import { FolderImport, MediaPicker } from './editorMedia.tsx';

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

export function NewQuizPage() {
  const { api, session } = useServices();
  const hostKey = session.getHostKey();
  if (!hostKey) return <Navigate to="/host" replace />;
  return (
    <QuizEditor
      heading="New quiz"
      initialDraft={blankDraft}
      offerExample
      onSave={(quiz) => api.createQuiz(hostKey, quiz)}
    />
  );
}

export function EditQuizPage() {
  const { session } = useServices();
  const { quizId } = useParams();
  const hostKey = session.getHostKey();
  if (!hostKey || !quizId) return <Navigate to="/host" replace />;
  // The key remounts the page if the id in the URL changes, so no state leaks between quizzes.
  return <LoadedQuizEditor key={quizId} hostKey={hostKey} quizId={quizId} />;
}

/** Fetches the quiz first: the editor copies it into its draft once, when it mounts. */
function LoadedQuizEditor({ hostKey, quizId }: { hostKey: string; quizId: string }) {
  const { api } = useServices();
  const [quiz, setQuiz] = useState<QuizInput | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.getQuiz(hostKey, quizId).then(
      (detail) => {
        if (!cancelled) setQuiz(detail.quiz);
      },
      (e: unknown) => {
        if (!cancelled)
          setError(e instanceof ApiRequestError ? e.message : 'Could not load the quiz.');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, hostKey, quizId]);

  if (quiz === null) {
    return (
      <Page title="Edit quiz">
        {error ? <ErrorBanner message={error} /> : <p className="lead">Loading…</p>}
        <Link to="/host" className="link-button">
          Back to quizzes
        </Link>
      </Page>
    );
  }
  return (
    <QuizEditor
      heading="Edit quiz"
      initialDraft={() => toDraft(quiz)}
      onSave={(changed) => api.updateQuiz(hostKey, quizId, changed)}
    />
  );
}

/** The form shared by "New quiz" and "Edit quiz"; they differ in what it starts with and saves to. */
function QuizEditor({
  heading,
  initialDraft,
  offerExample = false,
  onSave,
}: {
  heading: string;
  initialDraft: () => Draft;
  /** Only for new quizzes: loading the example replaces everything in the form. */
  offerExample?: boolean;
  onSave: (quiz: QuizInput) => Promise<unknown>;
}) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft>(initialDraft);
  const library = useLibrary();
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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
      await onSave(parsed.data);
      void navigate('/host');
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Could not save the quiz.');
      setSaving(false);
    }
  }

  return (
    <Page title={heading}>
      <div className="actions actions--inline">
        {offerExample ? (
          <button
            type="button"
            className="link-button"
            onClick={() => setDraft(toDraft(exampleQuiz))}
          >
            Load the example quiz
          </button>
        ) : null}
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
                  library={library.entries}
                  answers={answersOf(q)}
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
                    library={library.entries}
                    answers={answersOf(q)}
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
            <FolderImport
              label={`Round ${ri + 1}`}
              library={library.entries}
              onAdd={(added: DraftQuestion[]) =>
                updateRound(ri, {
                  // An untouched blank question is replaced rather than left at the top.
                  questions: [...round.questions.filter((q) => !isBlankQuestion(q)), ...added],
                })
              }
            />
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
