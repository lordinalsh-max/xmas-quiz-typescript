import { useState, type SubmitEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { JoinGameRequestSchema } from '@xmas-quiz/shared';
import { ApiRequestError } from '../api/client.ts';
import { ErrorBanner, Page } from '../components/common.tsx';
import { useServices } from '../services.tsx';

type FieldErrors = Partial<Record<'joinCode' | 'name', string>>;

export function JoinPage() {
  const { api, session } = useServices();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [joinCode, setJoinCode] = useState(params.get('code') ?? '');
  const [name, setName] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    // Same zod schema the server uses: friendly feedback before any network round trip.
    const parsed = JoinGameRequestSchema.safeParse({ joinCode, name });
    if (!parsed.success) {
      const errors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if ((field === 'joinCode' || field === 'name') && !errors[field])
          errors[field] = issue.message;
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      const joined = await api.joinGame(parsed.data);
      session.setPlayer({
        gameId: joined.gameId,
        playerId: joined.playerId,
        playerToken: joined.playerToken,
        name: joined.name,
      });
      void navigate('/play');
    } catch (e) {
      setError(
        e instanceof ApiRequestError ? e.message : 'Something went wrong. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title="Join the quiz">
      <form
        className="form"
        noValidate
        onSubmit={(e) => {
          void submit(e);
        }}
      >
        {/* Errors sit outside the <label>: inside it they'd become part of the input's
            accessible name. aria-describedby links them instead. */}
        <div className="field">
          <label className="field__label" htmlFor="join-code">
            Game code
          </label>
          <input
            id="join-code"
            className="field__input field__input--code"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            inputMode="text"
            maxLength={12}
            aria-invalid={fieldErrors.joinCode ? true : undefined}
            aria-describedby={fieldErrors.joinCode ? 'code-error' : undefined}
          />
          {fieldErrors.joinCode ? (
            <span id="code-error" className="field__error">
              {fieldErrors.joinCode}
            </span>
          ) : null}
        </div>

        <div className="field">
          <label className="field__label" htmlFor="join-name">
            Your name
          </label>
          <input
            id="join-name"
            className="field__input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="nickname"
            maxLength={40}
            aria-invalid={fieldErrors.name ? true : undefined}
            aria-describedby={fieldErrors.name ? 'name-error' : undefined}
          />
          {fieldErrors.name ? (
            <span id="name-error" className="field__error">
              {fieldErrors.name}
            </span>
          ) : null}
        </div>

        {error ? <ErrorBanner message={error} /> : null}

        <button className="button button--primary" type="submit" disabled={busy}>
          {busy ? 'Joining…' : 'Join'}
        </button>
      </form>
    </Page>
  );
}
