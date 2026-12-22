import { describe, expect, it } from '@jest/globals';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PublicGameState, PublicQuestion } from '@xmas-quiz/shared';
import { renderApp, type Harness } from './harness.tsx';

const mc: PublicQuestion = {
  kind: 'multipleChoice',
  index: 0,
  roundIndex: 0,
  roundTitle: 'Christmas Films',
  choices: ['Dasher', 'Rudolph', 'Blitzen'],
  timeLimitSeconds: 20,
};

const state = (overrides: Partial<PublicGameState> = {}): PublicGameState => ({
  gameId: 'g1',
  joinCode: 'ACDEF',
  quizTitle: 'Family Quiz',
  phase: 'LOBBY',
  roundIndex: null,
  roundTitle: null,
  totalQuestions: 5,
  questionIndex: null,
  question: null,
  deadline: null,
  players: [
    { playerId: 'p1', name: 'Nan', score: 0, connected: true },
    { playerId: 'p2', name: 'Dad', score: 0, connected: true },
  ],
  ...overrides,
});

function joinedAsNan(h: Harness) {
  h.session.setPlayer({ gameId: 'g1', playerId: 'p1', playerToken: 't1', name: 'Nan' });
}

function openQuestion(h: Harness, question: PublicQuestion = mc) {
  h.connection().receive({ type: 'game.state', state: state(), serverNow: 1_000_000 });
  h.connection().receive({
    type: 'question.opened',
    question,
    deadline: 1_020_000,
    serverNow: 1_000_000,
  });
}

describe('Play page', () => {
  it('shows the GIF of a picture question', () => {
    const h = renderApp('/play', joinedAsNan);
    openQuestion(h, { ...mc, image: { url: '/media/elf.gif' } });
    expect(screen.getByRole('img', { name: 'Question picture' })).toHaveAttribute(
      'src',
      '/media/elf.gif',
    );
  });

  it('shows only the question number while the quizmaster reads it out', () => {
    const h = renderApp('/play', joinedAsNan);
    h.connection().receive({ type: 'game.state', state: state(), serverNow: 1_000_000 });
    h.connection().receive({
      type: 'question.ready',
      questionIndex: 2,
      roundIndex: 0,
      roundTitle: 'Christmas Films',
    });
    expect(screen.getByRole('heading', { name: 'Question 3' })).toBeInTheDocument();
    expect(screen.getByText(/listen to the quizmaster/i)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('sends you to the join page if you have not joined', () => {
    renderApp('/play');
    expect(screen.getByRole('heading', { name: 'Join the quiz' })).toBeInTheDocument();
  });

  it('connects as the stored player and shows the lobby once synced', () => {
    const h = renderApp('/play', joinedAsNan);
    expect(screen.getByText('Getting the game…')).toBeInTheDocument();
    h.connection().receive({ type: 'game.state', state: state(), serverNow: 1_000_000 });
    expect(screen.getByRole('heading', { name: /you’re in, nan/i })).toBeInTheDocument();
    expect(screen.getByText('2 players so far')).toBeInTheDocument();
  });

  it('shows the question number with a countdown, and locks in a tapped answer', async () => {
    const user = userEvent.setup();
    const h = renderApp('/play', joinedAsNan);
    openQuestion(h);

    expect(screen.getByRole('heading', { name: 'Question 1' })).toBeInTheDocument();
    expect(screen.getByLabelText('20 seconds left')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Rudolph' }));
    expect(h.connection().sent).toContainEqual({
      type: 'player.submitAnswer',
      questionIndex: 0,
      answer: { kind: 'choice', choiceIndex: 1 },
    });
    expect(screen.getByRole('status')).toHaveTextContent('Sending your answer…');
    expect(screen.queryByRole('button', { name: 'Dasher' })).not.toBeInTheDocument();

    h.connection().receive({ type: 'answer.ack', questionIndex: 0 });
    expect(screen.getByRole('status')).toHaveTextContent('Answer locked in!');
  });

  it('accepts a typed answer for a free-text question', async () => {
    const user = userEvent.setup();
    const h = renderApp('/play', joinedAsNan);
    openQuestion(h, {
      kind: 'freeText',
      index: 1,
      roundIndex: 0,
      roundTitle: 'Books',
      timeLimitSeconds: 30,
    });

    const send = screen.getByRole('button', { name: 'Send answer' });
    expect(send).toBeDisabled();
    await user.type(screen.getByLabelText('Your answer'), '  Dickens ');
    await user.click(send);
    expect(h.connection().sent).toContainEqual({
      type: 'player.submitAnswer',
      questionIndex: 1,
      answer: { kind: 'text', text: 'Dickens' },
    });
  });

  it('tells the player if an answer could not be sent because they are offline', async () => {
    const user = userEvent.setup();
    const h = renderApp('/play', joinedAsNan);
    openQuestion(h);
    h.connection().connected = false;
    h.connection().status('reconnecting');

    expect(screen.getByRole('status')).toHaveTextContent('Reconnecting… hang on');
    await user.click(screen.getByRole('button', { name: 'Rudolph' }));
    expect(screen.getByRole('alert')).toHaveTextContent("your answer wasn't sent");
    // The choices stay available to try again.
    expect(screen.getByRole('button', { name: 'Rudolph' })).toBeInTheDocument();
  });

  it('shows a late answer as rejected, with the reason', async () => {
    const user = userEvent.setup();
    const h = renderApp('/play', joinedAsNan);
    openQuestion(h);
    await user.click(screen.getByRole('button', { name: 'Rudolph' }));
    h.connection().receive({
      type: 'error',
      code: 'TOO_LATE',
      message: "Time's up — that answer arrived too late.",
    });

    expect(screen.getByRole('alert')).toHaveTextContent('arrived too late');
    expect(screen.queryByText('Answer locked in!')).not.toBeInTheDocument();
  });

  it('reveals the answer and your points, then the scoreboard and podium', () => {
    const h = renderApp('/play', joinedAsNan);
    openQuestion(h);
    h.connection().receive({
      type: 'answer.revealed',
      questionIndex: 0,
      correctAnswer: 'Rudolph',
      you: { correct: true, points: 75 },
    });
    expect(screen.getByRole('heading', { name: 'Rudolph' })).toBeInTheDocument();
    expect(screen.getByText(/you got it! \+75/i)).toBeInTheDocument();

    const standings = [
      { playerId: 'p2', name: 'Dad', score: 100, rank: 1 },
      { playerId: 'p1', name: 'Nan', score: 1, rank: 2 },
    ];
    h.connection().receive({ type: 'scoreboard.updated', standings });
    expect(screen.getByText(/you’re/i)).toHaveTextContent(/#2 with 1 point$/);

    h.connection().receive({ type: 'game.finished', podium: standings });
    expect(screen.getByRole('heading', { name: /that’s the quiz/i })).toBeInTheDocument();
    expect(screen.getByText('You finished #2. Brilliant!')).toBeInTheDocument();
  });

  it('shows a wrong answer kindly', () => {
    const h = renderApp('/play', joinedAsNan);
    openQuestion(h);
    h.connection().receive({
      type: 'answer.revealed',
      questionIndex: 0,
      correctAnswer: 'Rudolph',
      you: { correct: false, points: 0 },
    });
    expect(screen.getByText(/not this time/i)).toBeInTheDocument();
  });

  it('takes a song answer in two parts and shows which halves were right', async () => {
    const user = userEvent.setup();
    const h = renderApp('/play', joinedAsNan);
    openQuestion(h, {
      kind: 'song',
      index: 0,
      roundIndex: 0,
      roundTitle: 'Music',
      timeLimitSeconds: 20,
    });
    // Phones stay silent: the host screen plays the clip.
    expect(document.querySelector('audio')).toBeNull();
    const send = screen.getByRole('button', { name: 'Send answer' });
    expect(send).toBeDisabled();
    await user.type(screen.getByLabelText('Song title'), ' Last Christmas ');
    await user.click(send);
    expect(h.connection().sent).toContainEqual({
      type: 'player.submitAnswer',
      questionIndex: 0,
      answer: { kind: 'song', title: 'Last Christmas', artist: '' },
    });

    h.connection().receive({
      type: 'answer.revealed',
      questionIndex: 0,
      correctAnswer: 'Last Christmas by Wham!',
      you: { correct: false, points: 38, parts: { title: true, artist: false } },
    });
    expect(screen.getByText('Title ✅ · Artist ❌')).toBeInTheDocument();
    expect(screen.getByText(/half right! \+38/i)).toBeInTheDocument();
  });

  it('closes the connection when leaving the page', () => {
    const h = renderApp('/play', joinedAsNan);
    h.unmount();
    expect(h.connection().closed).toBe(true);
  });
});

describe('Play page after a reconnect', () => {
  it('redraws a reveal the phone slept through, with the result', () => {
    const h = renderApp('/play', joinedAsNan);
    h.connection().receive({
      type: 'game.state',
      state: state({
        phase: 'ANSWER_REVEALED',
        questionIndex: 0,
        question: mc,
        roundIndex: 0,
        roundTitle: 'Christmas Films',
      }),
      serverNow: 1_000_000,
      reveal: { questionIndex: 0, correctAnswer: 'Rudolph', you: { correct: true, points: 75 } },
      yourAnswer: { questionIndex: 0 },
    });
    expect(screen.getByRole('heading', { name: 'Rudolph' })).toBeInTheDocument();
    expect(screen.getByText(/you got it! \+75/i)).toBeInTheDocument();
  });

  it('shows "locked in" instead of the choices if the answer was already recorded', () => {
    const h = renderApp('/play', joinedAsNan);
    h.connection().receive({
      type: 'game.state',
      state: state({ phase: 'QUESTION_OPEN', questionIndex: 0, question: mc, deadline: 1_020_000 }),
      serverNow: 1_000_000,
      yourAnswer: { questionIndex: 0 },
    });
    expect(screen.getByRole('status')).toHaveTextContent('Answer locked in!');
    expect(screen.queryByRole('button', { name: 'Rudolph' })).not.toBeInTheDocument();
  });
});
