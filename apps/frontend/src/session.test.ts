import { beforeEach, describe, expect, it } from '@jest/globals';
import { createSession } from './session.ts';

beforeEach(() => sessionStorage.clear());

describe('session', () => {
  it('round-trips the player and host credentials', () => {
    const s = createSession(sessionStorage);
    s.setPlayer({ gameId: 'g', playerId: 'p', playerToken: 't', name: 'Nan' });
    s.setHostKey('secret');
    s.setHostGame({ gameId: 'g', hostToken: 'h', joinCode: 'ACDEF' });
    expect(s.getPlayer()).toEqual({ gameId: 'g', playerId: 'p', playerToken: 't', name: 'Nan' });
    expect(s.getHostKey()).toBe('secret');
    expect(s.getHostGame('g')).toEqual({ gameId: 'g', hostToken: 'h', joinCode: 'ACDEF' });
    expect(s.getHostGame('other')).toBeNull();
  });

  it('treats tampered or corrupt storage as signed out', () => {
    sessionStorage.setItem('xmas-quiz.player', '{"gameId":"g"}');
    sessionStorage.setItem('xmas-quiz.hostKey', '{not json');
    const s = createSession(sessionStorage);
    expect(s.getPlayer()).toBeNull();
    expect(s.getHostKey()).toBeNull();
  });

  it('clears credentials', () => {
    const s = createSession(sessionStorage);
    s.setHostKey('secret');
    s.clearHostKey();
    expect(s.getHostKey()).toBeNull();
  });

  it('keeps working when storage is unavailable', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => undefined,
    } as unknown as Storage;
    const s = createSession(broken);
    expect(() => s.setHostKey('x')).not.toThrow();
    expect(s.getHostKey()).toBeNull();
  });
});
