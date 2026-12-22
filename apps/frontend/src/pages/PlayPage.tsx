import { useState, type SubmitEvent } from 'react';
import { Link, Navigate } from 'react-router';
import type { ConnectQuery, PublicQuestion } from '@xmas-quiz/shared';
import {
  ConnectionBanner,
  Countdown,
  ErrorBanner,
  Page,
  StandingsList,
} from '../components/common.tsx';
import { useGame, type GameControls } from '../live/useGame.ts';
import { useServices } from '../services.tsx';
import type { GameView } from '../state/gameReducer.ts';

/** The player's phone: one screen that follows the host through the game. */
export function PlayPage() {
  const { session } = useServices();
  const player = session.getPlayer();
  // A new object every render is fine: useGame only reconnects when the primitive values
  // inside it change.
  const query: ConnectQuery | null = player
    ? {
        role: 'player',
        gameId: player.gameId,
        playerId: player.playerId,
        token: player.playerToken,
      }
    : null;
  const game = useGame(query);

  if (!player) return <Navigate to="/join" replace />;
  const { view } = game;

  return (
    <Page>
      <ConnectionBanner status={view.connection} />
      {view.error ? (
        <ErrorBanner message={view.error.message} onDismiss={game.dismissError} />
      ) : null}
      {view.synced ? (
        <PlayerScreen game={game} name={player.name} playerId={player.playerId} />
      ) : (
        <p className="lead">Getting the game…</p>
      )}
    </Page>
  );
}

function PlayerScreen({
  game,
  name,
  playerId,
}: {
  game: GameControls;
  name: string;
  playerId: string;
}) {
  const { view } = game;
  switch (view.phase) {
    case 'LOBBY':
      return (
        <section className="stage">
          <h1>You&rsquo;re in, {name}! 🎉</h1>
          <p className="lead">Waiting for the quiz to start…</p>
          <p>
            {view.players.length} {view.players.length === 1 ? 'player' : 'players'} so far
          </p>
        </section>
      );
    case 'ROUND_INTRO':
      return (
        <section className="stage">
          <p className="eyebrow">Round {(view.round?.index ?? 0) + 1}</p>
          <h1>{view.round?.title}</h1>
          <p className="lead">Get ready…</p>
        </section>
      );
    case 'QUESTION_READY':
      return (
        <section className="stage">
          <p className="eyebrow">{view.round?.title}</p>
          <h1>Question {(view.questionIndex ?? 0) + 1}</h1>
          <p className="lead">Listen to the quizmaster… 👂</p>
        </section>
      );
    case 'QUESTION_OPEN':
      // key: a fresh AnswerScreen (empty text box, no stale error) for every question.
      return view.question && view.deadline !== null ? (
        <AnswerScreen
          key={view.question.index}
          game={game}
          question={view.question}
          deadline={view.deadline}
        />
      ) : null;
    case 'QUESTION_CLOSED':
      return (
        <section className="stage">
          <h1>Time&rsquo;s up! ⏰</h1>
          <p className="lead">
            {view.myAnswer ? 'Your answer is in. Fingers crossed…' : 'No answer this time.'}
          </p>
        </section>
      );
    case 'ANSWER_REVEALED':
      return <RevealScreen view={view} />;
    case 'SCOREBOARD': {
      const me = view.standings.find((s) => s.playerId === playerId);
      return (
        <section className="stage">
          <h1>Scores</h1>
          {me ? (
            <p className="lead">
              You&rsquo;re <strong>#{me.rank}</strong> with {me.score.toLocaleString('en-GB')}{' '}
              {me.score === 1 ? 'point' : 'points'}
            </p>
          ) : null}
          <StandingsList standings={view.standings.slice(0, 5)} highlight={playerId} />
        </section>
      );
    }
    case 'FINISHED': {
      const podium = view.podium ?? [];
      const mine = podium.find((s) => s.playerId === playerId);
      return (
        <section className="stage">
          <h1>That&rsquo;s the quiz! 🏆</h1>
          {mine ? (
            <p className="lead">You finished #{mine.rank}. Brilliant!</p>
          ) : (
            <p className="lead">Thanks for playing!</p>
          )}
          <StandingsList standings={podium} highlight={playerId} />
          <Link className="button" to="/">
            Done
          </Link>
        </section>
      );
    }
  }
}

function AnswerScreen({
  game,
  question,
  deadline,
}: {
  game: GameControls;
  question: PublicQuestion;
  deadline: number;
}) {
  const { view } = game;
  const answered = view.myAnswer?.questionIndex === question.index ? view.myAnswer : null;
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [notSent, setNotSent] = useState(false);

  function send(answer: Parameters<GameControls['submitAnswer']>[1]) {
    setNotSent(!game.submitAnswer(question.index, answer));
  }

  function submitText(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (text.trim() !== '') send({ kind: 'text', text: text.trim() });
  }

  function submitSong(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (title.trim() !== '' || artist.trim() !== '') {
      send({ kind: 'song', title: title.trim(), artist: artist.trim() });
    }
  }

  return (
    <section className="stage stage--question">
      <p className="eyebrow">{question.roundTitle}</p>
      <h1>Question {question.index + 1}</h1>
      <Countdown
        deadline={deadline}
        timeLimitSeconds={question.timeLimitSeconds}
        clockOffsetMs={view.clockOffsetMs}
      />
      {question.kind !== 'song' && question.image ? (
        <img className="question-media" src={question.image.url} alt="Question picture" />
      ) : null}

      {answered ? (
        <p className="locked" role="status">
          {answered.acked ? '✅ Answer locked in!' : 'Sending your answer…'}
        </p>
      ) : question.kind === 'song' ? (
        <form className="form" onSubmit={submitSong}>
          <p className="small">🎵 Listen to the song. Half points for each part.</p>
          <label className="field">
            <span className="field__label">Song title</span>
            <input
              className="field__input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoComplete="off"
              maxLength={100}
            />
          </label>
          <label className="field">
            <span className="field__label">Artist</span>
            <input
              className="field__input"
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
              autoComplete="off"
              maxLength={100}
            />
          </label>
          <button
            className="button button--primary"
            type="submit"
            disabled={title.trim() === '' && artist.trim() === ''}
          >
            Send answer
          </button>
        </form>
      ) : question.kind === 'multipleChoice' ? (
        <div className="choices" role="group" aria-label="Answers">
          {question.choices.map((choice, i) => (
            <button
              key={choice}
              type="button"
              className={`button choice choice--${i}`}
              onClick={() => send({ kind: 'choice', choiceIndex: i })}
            >
              {choice}
            </button>
          ))}
        </div>
      ) : (
        <form className="form" onSubmit={submitText}>
          <label className="field">
            <span className="field__label">Your answer</span>
            <input
              className="field__input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoComplete="off"
              maxLength={100}
            />
          </label>
          <button className="button button--primary" type="submit" disabled={text.trim() === ''}>
            Send answer
          </button>
        </form>
      )}
      {notSent ? (
        <ErrorBanner message="Not connected — your answer wasn't sent. Try again in a moment." />
      ) : null}
    </section>
  );
}

function RevealScreen({ view }: { view: GameView }) {
  const you = view.reveal?.you;
  return (
    <section className="stage" aria-live="polite">
      <p className="eyebrow">The answer was</p>
      <h1>{view.reveal?.correctAnswer ?? '…'}</h1>
      {you?.parts ? (
        <p className="lead">
          Title {you.parts.title ? '✅' : '❌'} · Artist {you.parts.artist ? '✅' : '❌'}
        </p>
      ) : null}
      {you ? (
        you.points > 0 ? (
          <p className="result result--good">
            {you.correct ? '🎉 You got it!' : '👍 Half right!'} +
            {you.points.toLocaleString('en-GB')}
          </p>
        ) : (
          <p className="result result--bad">Not this time 🙈</p>
        )
      ) : null}
    </section>
  );
}
