import { z } from 'zod';

/**
 * Credentials kept in sessionStorage: they survive a page refresh or a phone waking up, but
 * not closing the tab. Everything read back is validated — storage is user-editable input.
 */
const PlayerSessionSchema = z.object({
  gameId: z.string(),
  playerId: z.string(),
  playerToken: z.string(),
  name: z.string(),
});
export type PlayerSession = z.infer<typeof PlayerSessionSchema>;

const HostGameSchema = z.object({
  gameId: z.string(),
  hostToken: z.string(),
  joinCode: z.string(),
});
export type HostGameSession = z.infer<typeof HostGameSchema>;

const KEYS = {
  player: 'xmas-quiz.player',
  hostKey: 'xmas-quiz.hostKey',
  hostGame: (gameId: string) => `xmas-quiz.hostGame.${gameId}`,
};

function read<T>(storage: Storage, key: string, schema: z.ZodType<T>): T | null {
  try {
    const raw = storage.getItem(key);
    if (raw === null) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null; // private mode, blocked storage or corrupt JSON: behave as "not signed in"
  }
}

function write(storage: Storage, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: the session just won't survive a refresh.
  }
}

export function createSession(storage: Storage = sessionStorage) {
  return {
    getPlayer: () => read(storage, KEYS.player, PlayerSessionSchema),
    setPlayer: (player: PlayerSession) => write(storage, KEYS.player, player),
    clearPlayer: () => storage.removeItem(KEYS.player),

    getHostKey: () => read(storage, KEYS.hostKey, z.string().min(1)),
    setHostKey: (key: string) => write(storage, KEYS.hostKey, key),
    clearHostKey: () => storage.removeItem(KEYS.hostKey),

    getHostGame: (gameId: string) => read(storage, KEYS.hostGame(gameId), HostGameSchema),
    setHostGame: (game: HostGameSession) => write(storage, KEYS.hostGame(game.gameId), game),
  };
}

export type Session = ReturnType<typeof createSession>;
