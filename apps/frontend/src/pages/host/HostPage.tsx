import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import type { QuizSummaryResponse } from '@xmas-quiz/shared';
import { ApiRequestError } from '../../api/client.ts';
import { ErrorBanner, Page } from '../../components/common.tsx';
import { useServices } from '../../services.tsx';

/** Host home: unlock with the passphrase, then pick a quiz and start a game. */
export function HostPage() {
  const { session } = useServices();
  const [hostKey, setHostKey] = useState(session.getHostKey);
  // Stable identity: QuizList's effect depends on onLock, and an inline arrow would be a new
  // function every render — re-running the fetch on every render, forever.
  const lock = useCallback(() => {
    session.clearHostKey();
    setHostKey(null);
  }, [session]);
  return hostKey ? (
    <QuizList hostKey={hostKey} onLock={lock} />
  ) : (
    <Unlock onUnlocked={setHostKey} />
  );
}

function Unlock({ onUnlocked }: { onUnlocked: (key: string) => void }) {
  const { api, session } = useServices();
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.listQuizzes(passphrase); // the server is the judge of the passphrase
      session.setHostKey(passphrase);
      onUnlocked(passphrase);
    } catch (e) {
      setError(
        e instanceof ApiRequestError && e.status === 401
          ? "That passphrase isn't right."
          : e instanceof Error
            ? e.message
            : 'Something went wrong.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title="Host a quiz">
      <form
        className="form"
        onSubmit={(e) => {
          void submit(e);
        }}
      >
        <label className="field">
          <span className="field__label">Host passphrase</span>
          <input
            className="field__input"
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            autoComplete="current-password"
          />
        </label>
        {error ? <ErrorBanner message={error} /> : null}
        <button
          className="button button--primary"
          type="submit"
          disabled={busy || passphrase === ''}
        >
          {busy ? 'Checking…' : 'Unlock'}
        </button>
      </form>
    </Page>
  );
}

function QuizList({ hostKey, onLock }: { hostKey: string; onLock: () => void }) {
  const { api, session } = useServices();
  const navigate = useNavigate();
  const [quizzes, setQuizzes] = useState<QuizSummaryResponse[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.listQuizzes(hostKey).then(
      (list) => {
        if (!cancelled) setQuizzes(list);
      },
      (e: unknown) => {
        if (cancelled) return;
        if (e instanceof ApiRequestError && e.status === 401) onLock();
        else setError(e instanceof Error ? e.message : 'Could not load quizzes.');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, hostKey, onLock]);

  async function start(quizId: string) {
    setStarting(quizId);
    setError(null);
    try {
      const game = await api.createGame(hostKey, quizId);
      session.setHostGame({
        gameId: game.gameId,
        hostToken: game.hostToken,
        joinCode: game.joinCode,
      });
      void navigate(`/host/game/${game.gameId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the game.');
      setStarting(null);
    }
  }

  return (
    <Page title="Your quizzes">
      {error ? <ErrorBanner message={error} /> : null}
      {quizzes === null ? (
        <p className="lead">Loading…</p>
      ) : quizzes.length === 0 ? (
        <p className="lead">No quizzes yet — make your first one.</p>
      ) : (
        <ul className="quiz-list">
          {quizzes.map((q) => (
            <li key={q.quizId} className="quiz-list__item">
              <span>
                <strong>{q.title}</strong>
                <br />
                {q.questionCount} {q.questionCount === 1 ? 'question' : 'questions'}
              </span>
              <div className="quiz-list__actions">
                <Link
                  className="button"
                  to={`/host/quizzes/${encodeURIComponent(q.quizId)}/edit`}
                  aria-label={`Edit ${q.title}`}
                >
                  Edit
                </Link>
                <button
                  type="button"
                  className="button button--primary"
                  disabled={starting !== null}
                  onClick={() => {
                    void start(q.quizId);
                  }}
                >
                  {starting === q.quizId ? 'Starting…' : 'Start game'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <Link className="button" to="/host/quizzes/new">
          Create a quiz
        </Link>
        <Link className="button" to="/host/library">
          Media library
        </Link>
        <button type="button" className="link-button" onClick={onLock}>
          Lock host mode
        </button>
      </div>
    </Page>
  );
}
