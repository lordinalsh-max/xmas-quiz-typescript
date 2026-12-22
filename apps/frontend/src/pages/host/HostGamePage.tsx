import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { LEGAL_HOST_COMMANDS, type ConnectQuery, type HostCommand } from '@xmas-quiz/shared';
import {
  ConnectionBanner,
  Countdown,
  ErrorBanner,
  Page,
  StandingsList,
} from '../../components/common.tsx';
import { useGame } from '../../live/useGame.ts';
import { useServices } from '../../services.tsx';
import type { GameView } from '../../state/gameReducer.ts';

const LABELS: Record<HostCommand, string> = {
  startGame: 'Start the quiz',
  showQuestion: 'Show the question',
  openQuestion: 'Open answers',
  closeQuestion: 'Stop answers',
  revealAnswer: 'Reveal the answer',
  showScoreboard: 'Show scores',
  next: 'Next',
  endGame: 'End game',
};

/** The command that moves the game forward in each phase: drawn as the big button. */
const PRIMARY: Partial<Record<GameView['phase'], HostCommand>> = {
  LOBBY: 'startGame',
  ROUND_INTRO: 'showQuestion',
  QUESTION_READY: 'openQuestion',
  QUESTION_OPEN: 'revealAnswer',
  QUESTION_CLOSED: 'revealAnswer',
  ANSWER_REVEALED: 'showScoreboard',
  SCOREBOARD: 'next',
};

/**
 * The quizmaster's own screen. It shows each question in full so they can read it aloud, so it
 * should not be on a TV the players can see (ADR 0016).
 */
export function HostGamePage() {
  const { gameId = '' } = useParams();
  const { session } = useServices();
  const hostGame = session.getHostGame(gameId);
  // useGame reconnects only when these primitive values change, so no memoisation is needed.
  const query: ConnectQuery | null = hostGame
    ? { role: 'host', gameId, token: hostGame.hostToken }
    : null;
  const { view, sendCommand, dismissError } = useGame(query);
  const [notSent, setNotSent] = useState(false);

  if (!hostGame) {
    return (
      <Page title="Game not found here">
        <p className="lead">
          This game was started in a different browser or tab. Start a new one from your quizzes.
        </p>
        <Link className="button" to="/host">
          Your quizzes
        </Link>
      </Page>
    );
  }

  const joinUrl = `${window.location.origin}/join?code=${hostGame.joinCode}`;
  const commands = LEGAL_HOST_COMMANDS[view.phase];
  const primary = PRIMARY[view.phase];

  function run(command: HostCommand) {
    if (command === 'endGame' && !window.confirm('End the game now? Scores so far will be final.'))
      return;
    setNotSent(!sendCommand(command));
  }

  return (
    <Page>
      <ConnectionBanner status={view.connection} />
      {view.error ? <ErrorBanner message={view.error.message} onDismiss={dismissError} /> : null}
      {notSent ? (
        <ErrorBanner
          message="Not connected — that didn't go through. Try again in a moment."
          onDismiss={() => setNotSent(false)}
        />
      ) : null}

      <header className="host-header">
        <span>
          Join at <strong>{window.location.host}/join</strong> with code
        </span>
        <span
          className="join-code"
          aria-label={`Join code ${hostGame.joinCode.split('').join(' ')}`}
        >
          {hostGame.joinCode}
        </span>
      </header>

      <HostStage view={view} joinUrl={joinUrl} />

      <div className="host-controls" role="group" aria-label="Game controls">
        {commands.map((command) => (
          <button
            key={command}
            type="button"
            className={
              command === primary
                ? 'button button--primary'
                : command === 'endGame'
                  ? 'link-button'
                  : 'button'
            }
            disabled={view.connection !== 'open'}
            onClick={() => run(command)}
          >
            {command === 'next' && view.phase === 'ANSWER_REVEALED'
              ? 'Skip scores'
              : LABELS[command]}
          </button>
        ))}
        {view.phase === 'FINISHED' ? (
          <Link className="button" to="/host">
            Back to quizzes
          </Link>
        ) : null}
      </div>
    </Page>
  );
}

function HostStage({ view, joinUrl }: { view: GameView; joinUrl: string }) {
  switch (view.phase) {
    case 'LOBBY':
      return (
        <section className="stage">
          <h1>{view.quizTitle ?? 'Christmas Quiz'}</h1>
          <p className="lead">
            {view.players.length === 0
              ? 'Waiting for players to join…'
              : `${view.players.length} joined`}
          </p>
          <ul className="player-chips" aria-label="Players">
            {view.players.map((p) => (
              <li key={p.playerId} className="player-chip">
                {p.name}
              </li>
            ))}
          </ul>
          <p className="small">
            Link: <a href={joinUrl}>{joinUrl}</a>
          </p>
        </section>
      );
    case 'ROUND_INTRO':
      return (
        <section className="stage">
          <p className="eyebrow">Round {(view.round?.index ?? 0) + 1}</p>
          <h1>{view.round?.title}</h1>
        </section>
      );
    case 'QUESTION_READY':
    case 'QUESTION_OPEN':
    case 'QUESTION_CLOSED':
    case 'ANSWER_REVEALED':
      return view.question ? (
        <section className="stage stage--question">
          <p className="eyebrow">
            Question {view.question.index + 1} of {view.totalQuestions} · {view.question.roundTitle}
          </p>
          {view.phase === 'QUESTION_OPEN' && view.deadline !== null ? (
            <Countdown
              deadline={view.deadline}
              timeLimitSeconds={view.question.timeLimitSeconds}
              clockOffsetMs={view.clockOffsetMs}
            />
          ) : null}
          {/* Not while reading: the clip starts for everyone when answers open. */}
          {view.question.kind === 'song' &&
          view.question.audio &&
          view.phase !== 'QUESTION_READY' ? (
            <SongPlayer
              key={view.question.index}
              url={view.question.audio.url}
              phase={view.phase}
            />
          ) : null}
          {view.question.kind !== 'song' && view.question.image ? (
            <img className="question-media" src={view.question.image.url} alt="Question picture" />
          ) : null}
          <h1 className="question">{view.question.prompt}</h1>
          {view.question.kind === 'multipleChoice' ? (
            <ol className="choices choices--display">
              {view.question.choices.map((c, i) => (
                <li
                  key={c}
                  className={`choice choice--${i}${view.reveal?.correctAnswer === c ? ' choice--correct' : ''}`}
                >
                  {c}
                </li>
              ))}
            </ol>
          ) : null}
          {view.phase === 'QUESTION_READY' ? (
            <p className="lead">
              {view.question.kind === 'song'
                ? 'Read this aloud, then open answers. The clip plays when you do.'
                : 'Read the question aloud, then open answers.'}
            </p>
          ) : view.phase === 'ANSWER_REVEALED' ? (
            <p className="result result--good" aria-live="polite">
              Answer: {view.reveal?.correctAnswer}
            </p>
          ) : (
            <p className="lead" aria-live="polite">
              {view.progress
                ? `${view.progress.answered} of ${view.progress.total} answered`
                : 'Waiting for answers…'}
              {view.phase === 'QUESTION_CLOSED' ? ' · answers closed' : ''}
            </p>
          )}
        </section>
      ) : null;
    case 'SCOREBOARD':
      return (
        <section className="stage">
          <h1>Scores</h1>
          <StandingsList standings={view.standings} />
        </section>
      );
    case 'FINISHED':
      return (
        <section className="stage">
          <h1>🏆 And the winner is…</h1>
          <StandingsList standings={view.podium ?? []} />
        </section>
      );
  }
}

/**
 * Plays a song question's clip through the host's speakers (players' phones stay silent, so
 * everyone hears one clip in sync). It starts when the question opens — the host has just
 * clicked "Open answers", which browsers count as permission to play sound — stops when
 * answers close, and plays again at the reveal. If the browser still blocks it, the button works.
 */
function SongPlayer({ url, phase }: { url: string; phase: GameView['phase'] }) {
  // useRef: a handle on the real <audio> element that survives re-renders (no Python analogue;
  // think of it as an instance attribute React keeps for this component).
  const audio = useRef<HTMLAudioElement>(null);
  const [blocked, setBlocked] = useState(false);

  const playFromStart = () => {
    const el = audio.current;
    if (!el) return;
    el.currentTime = 0;
    el.play().then(
      () => setBlocked(false),
      () => setBlocked(true),
    );
  };

  useEffect(() => {
    if (phase === 'QUESTION_OPEN' || phase === 'ANSWER_REVEALED') playFromStart();
    else audio.current?.pause();
  }, [phase]);

  return (
    <div className="song-player">
      <audio ref={audio} src={url} preload="auto" aria-label="Song clip" />
      <button type="button" className="button" onClick={playFromStart}>
        ▶ Play {blocked ? 'the clip' : 'again'}
      </button>
    </div>
  );
}
