import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { AnswerPayload, ConnectQuery, HostCommand } from '@xmas-quiz/shared';
import { useServices } from '../services.tsx';
import { gameReducer, initialGameView, type GameView } from '../state/gameReducer.ts';
import type { LiveConnection } from './connection.ts';

export interface GameControls {
  readonly view: GameView;
  /** Returns false if not connected (the UI says so instead of silently dropping it). */
  readonly submitAnswer: (questionIndex: number, answer: AnswerPayload) => boolean;
  readonly sendCommand: (command: HostCommand) => boolean;
  readonly dismissError: () => void;
}

/**
 * Connects to the live game for as long as the component is mounted. `query` is passed as
 * primitives so the effect only reconnects when the identity actually changes.
 */
export function useGame(query: ConnectQuery | null): GameControls {
  const { connect, now } = useServices();
  const [view, dispatch] = useReducer(gameReducer, initialGameView);
  const connection = useRef<LiveConnection | null>(null);

  const role = query?.role;
  const gameId = query?.gameId;
  const token = query?.token;
  const playerId = query?.role === 'player' ? query.playerId : undefined;

  useEffect(() => {
    if (role === undefined || gameId === undefined || token === undefined) return;
    const q: ConnectQuery =
      role === 'player'
        ? { role, gameId, token, playerId: playerId ?? '' }
        : { role, gameId, token };
    const conn = connect(q, {
      onMessage: (message) => dispatch({ type: 'server', message, receivedAt: now() }),
      onStatus: (status) => dispatch({ type: 'connection', status }),
    });
    connection.current = conn;
    return () => {
      conn.close();
      connection.current = null;
    };
  }, [connect, now, role, gameId, token, playerId]);

  const submitAnswer = useCallback((questionIndex: number, answer: AnswerPayload) => {
    const sent =
      connection.current?.send({ type: 'player.submitAnswer', questionIndex, answer }) ?? false;
    if (sent) dispatch({ type: 'answerSent', questionIndex, answer });
    return sent;
  }, []);

  const sendCommand = useCallback(
    (command: HostCommand) => connection.current?.send({ type: 'host.command', command }) ?? false,
    [],
  );

  const dismissError = useCallback(() => dispatch({ type: 'dismissError' }), []);

  return { view, submitAnswer, sendCommand, dismissError };
}
