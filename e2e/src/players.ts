import WebSocket from 'ws';
import type { AnswerPayload, JoinGameResponse, ServerMessage } from '@xmas-quiz/shared';
import type { Target } from './target.ts';

/**
 * Simulated players. Cypress drives ONE browser (the host's TV screen), so the family's phones
 * are played by Node-side WebSocket clients, reached from the spec through `cy.task`. They
 * speak exactly the protocol a phone does: POST /games/join, then connect with the player
 * token, send `sync`, answer, and listen for the reveal.
 */

export interface RevealResult {
  readonly correct: boolean;
  readonly points: number;
}

const WAIT_MS = 15_000;

class SimulatedPlayer {
  private readonly messages: ServerMessage[] = [];
  private readonly waiters = new Set<() => void>();

  private constructor(
    readonly name: string,
    private readonly socket: WebSocket,
  ) {
    // The server only sends text frames; `isBinary` is false for every message we expect.
    socket.on('message', (data: WebSocket.RawData, isBinary: boolean) => {
      if (isBinary) return;
      const text = Buffer.isBuffer(data) ? data.toString('utf8') : '';
      this.messages.push(JSON.parse(text) as ServerMessage);
      for (const wake of this.waiters) wake();
    });
  }

  static async join(target: Target, joinCode: string, name: string): Promise<SimulatedPlayer> {
    const res = await fetch(`${target.httpApiUrl}/games/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ joinCode, name }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      throw new Error(`${name} could not join: HTTP ${res.status} ${await res.text()}`);
    }
    const joined = (await res.json()) as JoinGameResponse;

    const url = new URL(target.wsUrl);
    url.search = new URLSearchParams({
      role: 'player',
      gameId: joined.gameId,
      playerId: joined.playerId,
      token: joined.playerToken,
    }).toString();
    const socket = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', reject);
      socket.once('unexpected-response', (_req, response) =>
        reject(new Error(`${name}: WebSocket handshake returned ${response.statusCode}`)),
      );
    });

    const player = new SimulatedPlayer(name, socket);
    player.send({ type: 'sync' }); // $connect can't reply, so ask for the state
    await player.waitFor((m) => m.type === 'game.state');
    return player;
  }

  send(message: object): void {
    this.socket.send(JSON.stringify(message));
  }

  /** Resolves with the first message at or after position `from` that matches. */
  waitFor<T extends ServerMessage>(match: (m: ServerMessage) => m is T, from?: number): Promise<T>;
  waitFor(match: (m: ServerMessage) => boolean, from?: number): Promise<ServerMessage>;
  waitFor(match: (m: ServerMessage) => boolean, from = 0): Promise<ServerMessage> {
    return new Promise((resolve, reject) => {
      const check = () => {
        const found = this.messages.slice(from).find(match);
        if (!found) return false;
        cleanup();
        resolve(found);
        return true;
      };
      const timer = setTimeout(() => {
        cleanup();
        const seen = this.messages.map((m) => m.type).join(', ');
        reject(new Error(`${this.name} waited ${WAIT_MS} ms; saw only: ${seen}`));
      }, WAIT_MS);
      const cleanup = () => {
        clearTimeout(timer);
        this.waiters.delete(wake);
      };
      const wake = () => {
        check();
      };
      if (!check()) this.waiters.add(wake);
    });
  }

  async answer(questionIndex: number, answer: AnswerPayload): Promise<void> {
    await this.waitFor(
      (m) =>
        (m.type === 'question.opened' && m.question.index === questionIndex) ||
        (m.type === 'game.state' && m.state.question?.index === questionIndex),
    );
    const sentAt = this.messages.length;
    this.send({ type: 'player.submitAnswer', questionIndex, answer });
    const reply = await this.waitFor(
      (m) => (m.type === 'answer.ack' && m.questionIndex === questionIndex) || m.type === 'error',
      sentAt,
    );
    if (reply.type === 'error') {
      throw new Error(`${this.name}'s answer was rejected: ${reply.code} ${reply.message}`);
    }
  }

  async reveal(questionIndex: number): Promise<RevealResult> {
    const m = await this.waitFor(
      (msg): msg is Extract<ServerMessage, { type: 'answer.revealed' }> =>
        msg.type === 'answer.revealed' && msg.questionIndex === questionIndex,
    );
    if (!m.you) throw new Error(`${this.name} got a reveal without their own result`);
    return m.you;
  }

  close(): void {
    this.socket.close();
  }
}

/** The players of the current game, keyed by name. Lives in Cypress's Node process. */
const players = new Map<string, SimulatedPlayer>();

export async function joinPlayers(
  target: Target,
  joinCode: string,
  names: readonly string[],
): Promise<null> {
  closePlayers();
  for (const name of names) players.set(name, await SimulatedPlayer.join(target, joinCode, name));
  return null;
}

/** Answers in the order given, so earlier players earn a bigger speed bonus. */
export async function answer(
  questionIndex: number,
  answers: Readonly<Record<string, AnswerPayload>>,
): Promise<null> {
  for (const [name, payload] of Object.entries(answers)) {
    await player(name).answer(questionIndex, payload);
  }
  return null;
}

export async function reveals(questionIndex: number): Promise<Record<string, RevealResult>> {
  const results: Record<string, RevealResult> = {};
  for (const [name, p] of players) results[name] = await p.reveal(questionIndex);
  return results;
}

export function closePlayers(): null {
  for (const p of players.values()) p.close();
  players.clear();
  return null;
}

function player(name: string): SimulatedPlayer {
  const p = players.get(name);
  if (!p) throw new Error(`No simulated player called ${name}`);
  return p;
}
