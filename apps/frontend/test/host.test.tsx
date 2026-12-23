import { describe, expect, it, jest } from '@jest/globals';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LibraryEntry, PublicGameState, PublicQuestion } from '@xmas-quiz/shared';
import { ApiRequestError } from '../src/api/client.ts';
import { exampleQuiz } from '../src/host/exampleQuiz.ts';
import { renderApp, type Harness } from './harness.tsx';

const lobby: PublicGameState = {
  gameId: 'g1',
  joinCode: 'ACDEF',
  quizTitle: 'Family Quiz',
  phase: 'LOBBY',
  roundIndex: null,
  roundTitle: null,
  totalQuestions: 3,
  questionIndex: null,
  question: null,
  deadline: null,
  players: [{ playerId: 'p1', name: 'Nan', score: 0, connected: true }],
};

const question = {
  kind: 'multipleChoice',
  index: 0,
  roundIndex: 0,
  roundTitle: 'Films',
  prompt: 'Which reindeer has a red nose?',
  choices: ['Dasher', 'Rudolph'],
  timeLimitSeconds: 20,
} as const satisfies PublicQuestion;

const controls = () => within(screen.getByRole('group', { name: 'Game controls' }));
const buttonNames = () =>
  controls()
    .getAllByRole('button')
    .map((b) => b.textContent);

function hosting(h: Harness) {
  h.session.setHostGame({ gameId: 'g1', hostToken: 'host-token', joinCode: 'ACDEF' });
}

describe('Host: unlock and quizzes', () => {
  it('rejects a wrong passphrase', async () => {
    const user = userEvent.setup();
    renderApp('/host', ({ api }) => {
      api.listQuizzes.mockRejectedValue(
        new ApiRequestError(401, 'UNAUTHORISED', 'Host passphrase required.'),
      );
    });
    await user.type(screen.getByLabelText('Host passphrase'), 'humbug');
    await user.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("That passphrase isn't right.");
  });

  it('unlocks, lists quizzes and starts a game', async () => {
    const user = userEvent.setup();
    const h = renderApp('/host', ({ api }) => {
      api.listQuizzes.mockResolvedValue([
        { quizId: 'q1', title: 'Family Quiz', questionCount: 7, createdAt: 1, updatedAt: 1 },
      ]);
      api.createGame.mockResolvedValue({
        gameId: 'g1',
        joinCode: 'ACDEF',
        hostToken: 'host-token',
      });
    });
    await user.type(screen.getByLabelText('Host passphrase'), 'mince-pies');
    await user.click(screen.getByRole('button', { name: 'Unlock' }));

    expect(await screen.findByText('Family Quiz')).toBeInTheDocument();
    expect(h.session.getHostKey()).toBe('mince-pies');
    await user.click(screen.getByRole('button', { name: 'Start game' }));

    expect(h.api.createGame).toHaveBeenCalledWith('mince-pies', 'q1');
    expect(h.session.getHostGame('g1')).toEqual({
      gameId: 'g1',
      hostToken: 'host-token',
      joinCode: 'ACDEF',
    });
    expect(await screen.findByLabelText('Join code A C D E F')).toBeInTheDocument();
    expect(h.connection().query).toEqual({ role: 'host', gameId: 'g1', token: 'host-token' });
  });

  it('fetches the quiz list once, not on every render', async () => {
    const h = renderApp('/host', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.listQuizzes.mockResolvedValue([]);
    });
    expect(await screen.findByText(/no quizzes yet/i)).toBeInTheDocument();
    expect(h.api.listQuizzes).toHaveBeenCalledTimes(1);
  });
});

describe('Host: running a game', () => {
  it('explains when the game was started elsewhere', () => {
    renderApp('/host/game/g1');
    expect(screen.getByRole('heading', { name: 'Game not found here' })).toBeInTheDocument();
  });

  it('shows the join code and players, and only the commands legal in the lobby', async () => {
    const user = userEvent.setup();
    const h = renderApp('/host/game/g1', hosting);
    h.connection().receive({ type: 'game.state', state: lobby, serverNow: 1_000_000 });

    expect(screen.getByLabelText('Join code A C D E F')).toHaveTextContent('ACDEF');
    expect(
      within(screen.getByRole('list', { name: 'Players' })).getByText('Nan'),
    ).toBeInTheDocument();
    expect(buttonNames()).toEqual(['Start the quiz', 'End game']);

    await user.click(controls().getByRole('button', { name: 'Start the quiz' }));
    expect(h.connection().sent).toEqual([{ type: 'host.command', command: 'startGame' }]);
  });

  it('plays a song clip on the host screen: on open, stopped on close, again on reveal', () => {
    const play = jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    const pause = jest
      .spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => undefined);
    const song: PublicQuestion = {
      kind: 'song',
      index: 0,
      roundIndex: 0,
      roundTitle: 'Music',
      prompt: 'Name that tune!',
      audio: { url: '/media/clip.mp3' },
      timeLimitSeconds: 20,
    };
    const h = renderApp('/host/game/g1', hosting);
    const conn = h.connection();
    conn.receive({ type: 'game.state', state: lobby, serverNow: 1_000_000 });
    conn.receive({
      type: 'question.ready',
      questionIndex: 0,
      roundIndex: 0,
      roundTitle: 'Music',
      question: song,
    });
    // Nothing to play while the question is read out: the clip starts for everyone at once.
    expect(screen.queryByLabelText('Song clip')).not.toBeInTheDocument();
    expect(play).not.toHaveBeenCalled();
    conn.receive({
      type: 'question.opened',
      question: song,
      deadline: 1_020_000,
      serverNow: 1_000_000,
    });

    expect(screen.getByLabelText('Song clip')).toHaveAttribute('src', '/media/clip.mp3');
    expect(play).toHaveBeenCalledTimes(1);
    conn.receive({ type: 'question.closed', questionIndex: 0 });
    expect(pause).toHaveBeenCalled();
    conn.receive({
      type: 'answer.revealed',
      questionIndex: 0,
      correctAnswer: 'Last Christmas by Wham!',
    });
    expect(play).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Answer: Last Christmas by Wham!')).toBeInTheDocument();
    play.mockRestore();
    pause.mockRestore();
  });

  it('follows the game: reading, question, progress, reveal, scores', () => {
    const h = renderApp('/host/game/g1', hosting);
    const conn = h.connection();
    conn.receive({ type: 'game.state', state: lobby, serverNow: 1_000_000 });
    conn.receive({
      type: 'question.ready',
      questionIndex: 0,
      roundIndex: 0,
      roundTitle: 'Films',
      question,
    });
    expect(screen.getByRole('heading', { name: question.prompt })).toBeInTheDocument();
    expect(screen.getByText('Rudolph')).toBeInTheDocument();
    expect(screen.queryByLabelText(/seconds left/)).not.toBeInTheDocument();
    expect(buttonNames()).toEqual(['Open answers', 'End game']);

    conn.receive({ type: 'question.opened', question, deadline: 1_020_000, serverNow: 1_000_000 });

    expect(screen.getByRole('heading', { name: question.prompt })).toBeInTheDocument();
    expect(buttonNames()).toEqual(['Stop answers', 'Reveal the answer', 'End game']);
    conn.receive({ type: 'answers.progress', answered: 1, total: 2 });
    expect(screen.getByText('1 of 2 answered')).toBeInTheDocument();

    conn.receive({ type: 'answer.revealed', questionIndex: 0, correctAnswer: 'Rudolph' });
    expect(screen.getByText('Answer: Rudolph')).toBeInTheDocument();
    expect(buttonNames()).toEqual(['Show scores', 'Skip scores', 'End game']);

    conn.receive({
      type: 'scoreboard.updated',
      standings: [{ playerId: 'p1', name: 'Nan', score: 75, rank: 1 }],
    });
    expect(screen.getByRole('heading', { name: 'Scores' })).toBeInTheDocument();
    expect(buttonNames()).toEqual(['Next', 'End game']);
  });

  it('asks before ending the game', async () => {
    const user = userEvent.setup();
    const confirm = jest.spyOn(window, 'confirm');
    const h = renderApp('/host/game/g1', hosting);
    h.connection().receive({ type: 'game.state', state: lobby, serverNow: 1_000_000 });

    confirm.mockReturnValueOnce(false);
    await user.click(controls().getByRole('button', { name: 'End game' }));
    expect(h.connection().sent).toEqual([]);

    confirm.mockReturnValueOnce(true);
    await user.click(controls().getByRole('button', { name: 'End game' }));
    expect(h.connection().sent).toEqual([{ type: 'host.command', command: 'endGame' }]);
    confirm.mockRestore();
  });

  it('disables controls while reconnecting', () => {
    const h = renderApp('/host/game/g1', hosting);
    h.connection().receive({ type: 'game.state', state: lobby, serverNow: 1_000_000 });
    h.connection().status('reconnecting');
    expect(controls().getByRole('button', { name: 'Start the quiz' })).toBeDisabled();
  });
});

describe('Host: quiz editor', () => {
  const libraryEntries = [
    { folder: 'Films', name: 'Home Alone', kind: 'image', key: 'media/ha.gif', uploadedAt: 1 },
    { folder: 'Films', name: 'Elf', kind: 'image', key: 'media/elf.gif', uploadedAt: 1 },
    { folder: 'Films', name: 'The Grinch', kind: 'image', key: 'media/gr.gif', uploadedAt: 1 },
    { folder: 'Films', name: 'Love Actually', kind: 'image', key: 'media/la.gif', uploadedAt: 1 },
    { folder: 'Films', name: 'Die Hard', kind: 'image', key: 'media/dh.gif', uploadedAt: 1 },
    {
      folder: 'Songs',
      name: 'Last Christmas - Wham!',
      kind: 'audio',
      key: 'media/lc.mp3',
      uploadedAt: 1,
    },
    { folder: 'Songs', name: 'Silent Night', kind: 'audio', key: 'media/sn.mp3', uploadedAt: 1 },
  ] as const satisfies readonly LibraryEntry[];

  const savedQuestions = (h: Harness) => {
    const quiz = h.api.createQuiz.mock.calls[0]?.[1];
    return quiz?.rounds[0]?.questions ?? [];
  };

  function editorWithLibrary() {
    return renderApp('/host/quizzes/new', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.listLibrary.mockResolvedValue([...libraryEntries]);
      api.createQuiz.mockResolvedValue({
        quizId: 'q1',
        title: 'T',
        questionCount: 1,
        createdAt: 1,
        updatedAt: 1,
      });
      api.listQuizzes.mockResolvedValue([]);
    });
  }

  it('suggests the library GIF matching the answer and uses its key', async () => {
    const user = userEvent.setup();
    const h = editorWithLibrary();
    await user.type(screen.getByLabelText('Quiz title'), 'Films');
    await user.type(screen.getByLabelText('Question'), 'Which film is this?');
    await user.selectOptions(screen.getByLabelText('Type'), 'Type the answer');
    await user.type(screen.getByLabelText('Accepted answers (one per line)'), 'home alone');
    await user.click(screen.getByRole('button', { name: 'Choose from library' }));

    const panel = screen.getByRole('region', { name: 'Round 1 question 1 picture library' });
    const suggestion = within(panel).getByRole('button', { name: /⭐ Films \/ Home Alone/ });
    // Only pictures are offered for a picture, and the search narrows the rest.
    expect(within(panel).queryByText(/Silent Night/)).not.toBeInTheDocument();
    await user.type(within(panel).getByRole('searchbox'), 'grinch');
    expect(within(panel).getAllByRole('button')).toHaveLength(2); // suggestion + The Grinch
    await user.click(suggestion);

    expect(screen.getByText('From the library: Home Alone')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));
    expect(savedQuestions(h)).toEqual([
      expect.objectContaining({ kind: 'freeText', image: { key: 'media/ha.gif' } }),
    ]);
  });

  it('builds a round of picture questions from a library folder', async () => {
    const user = userEvent.setup();
    const h = editorWithLibrary();
    await user.type(screen.getByLabelText('Quiz title'), 'Films');
    await user.click(await screen.findByRole('button', { name: 'Add questions from a folder' }));
    await user.selectOptions(screen.getByLabelText('Picture questions are'), 'multipleChoice');
    await user.click(screen.getByRole('button', { name: 'Add 5 questions' }));
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));

    const questions = savedQuestions(h);
    // The untouched blank question was replaced, not kept.
    expect(questions).toHaveLength(5);
    for (const q of questions) {
      if (q.kind !== 'multipleChoice' || !q.image) throw new Error('expected a picture question');
      expect(q.prompt).toBe('Which film is this?');
      expect(q.choices).toHaveLength(4);
      const answer = libraryEntries.find((e) => e.key === q.image?.key)?.name;
      expect(q.choices[q.correctIndex]).toBe(answer);
    }
  });

  it('builds song questions with title and artist from the file names', async () => {
    const user = userEvent.setup();
    const h = editorWithLibrary();
    await user.type(screen.getByLabelText('Quiz title'), 'Tunes');
    await user.click(await screen.findByRole('button', { name: 'Add questions from a folder' }));
    await user.selectOptions(screen.getByLabelText('Library folder'), 'Songs');
    expect(screen.queryByLabelText('Picture questions are')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add 2 questions' }));

    // "Silent Night" has no " - Artist", so saving asks for the artist.
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Round 1, question 2, acceptedArtists');
    const [, silentNightArtists] = screen.getAllByLabelText('Accepted artists (one per line)');
    if (!silentNightArtists) throw new Error('expected two song questions');
    await user.type(silentNightArtists, 'Bing Crosby');
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));

    expect(savedQuestions(h)).toEqual([
      expect.objectContaining({
        kind: 'song',
        audio: { key: 'media/lc.mp3' },
        acceptedTitles: ['Last Christmas'],
        acceptedArtists: ['Wham!'],
      }),
      expect.objectContaining({
        kind: 'song',
        acceptedTitles: ['Silent Night'],
        acceptedArtists: ['Bing Crosby'],
      }),
    ]);
  });

  it('uploads a GIF for a question and saves its key', async () => {
    const user = userEvent.setup();
    const h = renderApp('/host/quizzes/new', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.uploadMedia.mockResolvedValue('media/elf.gif');
      api.createQuiz.mockResolvedValue({
        quizId: 'q1',
        title: 'T',
        questionCount: 1,
        createdAt: 1,
        updatedAt: 1,
      });
      api.listQuizzes.mockResolvedValue([]);
    });
    await user.type(screen.getByLabelText('Quiz title'), 'Films');
    await user.type(screen.getByLabelText('Question'), 'Which film is this?');
    const gif = new File(['GIF89a'], 'elf.gif', { type: 'image/gif' });
    await user.upload(screen.getByLabelText('Round 1 question 1 picture'), gif);

    expect(h.api.uploadMedia).toHaveBeenCalledWith('mince-pies', gif);
    expect(await screen.findByRole('img', { name: 'Round 1 question 1 picture' })).toHaveAttribute(
      'src',
      '/media/elf.gif',
    );
    await user.type(screen.getByLabelText('Choice 1'), 'Elf');
    await user.type(screen.getByLabelText('Choice 2'), 'Home Alone');
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));

    expect(h.api.createQuiz).toHaveBeenCalledWith(
      'mince-pies',
      expect.objectContaining({
        rounds: [
          expect.objectContaining({
            questions: [expect.objectContaining({ image: { key: 'media/elf.gif' } })],
          }),
        ],
      }),
    );
  });

  it('shows why an upload failed', async () => {
    const user = userEvent.setup();
    renderApp('/host/quizzes/new', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.uploadMedia.mockRejectedValue(new ApiRequestError(400, 'VALIDATION', 'Too big'));
    });
    await user.upload(
      screen.getByLabelText('Round 1 question 1 picture'),
      new File(['x'], 'x.gif', { type: 'image/gif' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Too big');
  });

  it('lists every problem instead of saving an incomplete quiz', async () => {
    const user = userEvent.setup();
    const h = renderApp('/host/quizzes/new', ({ session }) => session.setHostKey('mince-pies'));
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('title: Required');
    expect(alert).toHaveTextContent('Round 1, question 1, prompt: Required');
    expect(h.api.createQuiz).not.toHaveBeenCalled();
  });

  it('loads the example quiz and saves exactly that quiz', async () => {
    const user = userEvent.setup();
    const h = renderApp('/host/quizzes/new', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.createQuiz.mockResolvedValue({
        quizId: 'q1',
        title: exampleQuiz.title,
        questionCount: 7,
        createdAt: 1,
        updatedAt: 1,
      });
      api.listQuizzes.mockResolvedValue([]);
    });
    await user.click(screen.getByRole('button', { name: 'Load the example quiz' }));
    expect(screen.getByLabelText('Quiz title')).toHaveValue(exampleQuiz.title);
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));

    expect(h.api.createQuiz).toHaveBeenCalledWith('mince-pies', exampleQuiz);
    expect(await screen.findByRole('heading', { name: 'Your quizzes' })).toBeInTheDocument();
  });

  it('builds a song question from an uploaded clip and accepted titles and artists', async () => {
    const user = userEvent.setup();
    const h = renderApp('/host/quizzes/new', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.uploadMedia.mockResolvedValue('media/clip.mp3');
      api.createQuiz.mockResolvedValue({
        quizId: 'q1',
        title: 'T',
        questionCount: 1,
        createdAt: 1,
        updatedAt: 1,
      });
      api.listQuizzes.mockResolvedValue([]);
    });
    await user.type(screen.getByLabelText('Quiz title'), 'Tunes');
    await user.selectOptions(screen.getByLabelText('Type'), 'Name that tune');
    expect(screen.getByLabelText('Question')).toHaveValue('Name that tune!');
    expect(screen.queryByLabelText('Round 1 question 1 picture')).not.toBeInTheDocument();
    const clip = new File(['ID3'], 'clip.mp3', { type: 'audio/mpeg' });
    await user.upload(screen.getByLabelText('Round 1 question 1 clip'), clip);
    expect(await screen.findByLabelText('Round 1 question 1 clip')).toHaveAttribute(
      'src',
      '/media/clip.mp3',
    );
    await user.type(screen.getByLabelText('Accepted titles (one per line)'), 'Last Christmas');
    await user.type(
      screen.getByLabelText('Accepted artists (one per line)'),
      'Wham!{enter}George Michael',
    );
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));

    expect(h.api.createQuiz).toHaveBeenCalledWith('mince-pies', {
      title: 'Tunes',
      rounds: [
        {
          title: 'Round 1',
          questions: [
            {
              kind: 'song',
              prompt: 'Name that tune!',
              audio: { key: 'media/clip.mp3' },
              acceptedTitles: ['Last Christmas'],
              acceptedArtists: ['Wham!', 'George Michael'],
              timeLimitSeconds: 20,
            },
          ],
        },
      ],
    });
  });

  it('asks for a clip before saving a song question', async () => {
    const user = userEvent.setup();
    const h = renderApp('/host/quizzes/new', ({ session }) => session.setHostKey('mince-pies'));
    await user.type(screen.getByLabelText('Quiz title'), 'Tunes');
    await user.selectOptions(screen.getByLabelText('Type'), 'Name that tune');
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Round 1, question 1, audio');
    expect(h.api.createQuiz).not.toHaveBeenCalled();
  });

  it('builds a free-text question from one accepted answer per line', async () => {
    const user = userEvent.setup();
    const h = renderApp('/host/quizzes/new', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.createQuiz.mockResolvedValue({
        quizId: 'q1',
        title: 'T',
        questionCount: 1,
        createdAt: 1,
        updatedAt: 1,
      });
      api.listQuizzes.mockResolvedValue([]);
    });
    await user.type(screen.getByLabelText('Quiz title'), 'Mini quiz');
    await user.type(screen.getByLabelText('Question'), 'Who wrote A Christmas Carol?');
    await user.selectOptions(screen.getByLabelText('Type'), 'Type the answer');
    await user.type(
      screen.getByLabelText('Accepted answers (one per line)'),
      'Charles Dickens{enter}Dickens{enter}',
    );
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));

    expect(h.api.createQuiz).toHaveBeenCalledWith('mince-pies', {
      title: 'Mini quiz',
      rounds: [
        {
          title: 'Round 1',
          questions: [
            {
              kind: 'freeText',
              prompt: 'Who wrote A Christmas Carol?',
              acceptedAnswers: ['Charles Dickens', 'Dickens'],
              timeLimitSeconds: 20,
            },
          ],
        },
      ],
    });
  });

  it('sends you to unlock first if host mode is locked', () => {
    renderApp('/host/quizzes/new');
    expect(screen.getByLabelText('Host passphrase')).toBeInTheDocument();
  });
});

describe('Host: quiz list wording', () => {
  it('says "1 question", not "1 questions"', async () => {
    renderApp('/host', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.listQuizzes.mockResolvedValue([
        { quizId: 'q1', title: 'Tiny', questionCount: 1, createdAt: 1, updatedAt: 1 },
        { quizId: 'q2', title: 'Big', questionCount: 2, createdAt: 1, updatedAt: 1 },
      ]);
    });
    expect(await screen.findByText('1 question')).toBeInTheDocument();
    expect(screen.getByText('2 questions')).toBeInTheDocument();
  });
});

describe('Host: editing a quiz', () => {
  const summary = {
    quizId: 'q1',
    title: exampleQuiz.title,
    questionCount: 7,
    createdAt: 1,
    updatedAt: 1,
  };

  it('opens a quiz from the list, filled in, and saves the changes to the same quiz', async () => {
    const user = userEvent.setup();
    const h = renderApp('/host', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.listQuizzes.mockResolvedValue([summary]);
      api.getQuiz.mockResolvedValue({ ...summary, quiz: exampleQuiz });
      api.updateQuiz.mockResolvedValue(summary);
    });
    await user.click(await screen.findByRole('link', { name: `Edit ${exampleQuiz.title}` }));

    expect(await screen.findByRole('heading', { name: 'Edit quiz' })).toBeInTheDocument();
    expect(h.api.getQuiz).toHaveBeenCalledWith('mince-pies', 'q1');
    const title = await screen.findByLabelText('Quiz title');
    expect(title).toHaveValue(exampleQuiz.title);
    expect(screen.queryByRole('button', { name: /example quiz/i })).not.toBeInTheDocument();

    await user.clear(title);
    await user.type(title, 'Boxing Day Quiz');
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));

    expect(h.api.updateQuiz).toHaveBeenCalledWith('mince-pies', 'q1', {
      ...exampleQuiz,
      title: 'Boxing Day Quiz',
    });
    expect(h.api.createQuiz).not.toHaveBeenCalled();
    expect(await screen.findByRole('heading', { name: 'Your quizzes' })).toBeInTheDocument();
  });

  it('can add a choice to a question saved with only two', async () => {
    const user = userEvent.setup();
    const saved = {
      kind: 'multipleChoice' as const,
      prompt: 'Red nose?',
      choices: ['Dasher', 'Rudolph'],
      correctIndex: 1,
      timeLimitSeconds: 20,
    };
    const quizWith = (choices: string[]) => ({
      title: 'Mini',
      rounds: [{ title: 'Round 1', questions: [{ ...saved, choices }] }],
    });
    const h = renderApp('/host/quizzes/q1/edit', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.getQuiz.mockResolvedValue({ ...summary, quiz: quizWith(saved.choices) });
      api.updateQuiz.mockResolvedValue(summary);
      api.listQuizzes.mockResolvedValue([]);
    });
    await user.type(await screen.findByLabelText('Choice 3'), 'Vixen');
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));
    expect(h.api.updateQuiz).toHaveBeenCalledWith(
      'mince-pies',
      'q1',
      quizWith(['Dasher', 'Rudolph', 'Vixen']),
    );
  });

  it('says so when the quiz cannot be loaded', async () => {
    renderApp('/host/quizzes/nope/edit', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.getQuiz.mockRejectedValue(new ApiRequestError(404, 'NOT_FOUND', 'No such quiz.'));
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('No such quiz.');
    expect(screen.queryByRole('button', { name: 'Save quiz' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to quizzes' })).toBeInTheDocument();
  });
});
