import { describe, expect, it } from 'vitest';
import { ConnectQuerySchema, CreateGameRequestSchema, JoinGameRequestSchema } from '../src/api.ts';

describe('JoinGameRequestSchema', () => {
  it('normalises the code and the name together', () => {
    expect(JoinGameRequestSchema.parse({ joinCode: ' ac de f', name: '  Uncle   Ted ' })).toEqual({
      joinCode: 'ACDEF',
      name: 'Uncle Ted',
    });
  });

  it.each([
    ['missing name', { joinCode: 'ACDEF' }],
    ['bad code', { joinCode: 'NOPE', name: 'Ted' }],
    ['not an object', 'ACDEF'],
  ])('rejects %s', (_label, input) => {
    expect(JoinGameRequestSchema.safeParse(input).success).toBe(false);
  });
});

describe('CreateGameRequestSchema', () => {
  it('requires a quiz id', () => {
    expect(CreateGameRequestSchema.safeParse({ quizId: 'q-1' }).success).toBe(true);
    expect(CreateGameRequestSchema.safeParse({ quizId: '' }).success).toBe(false);
    expect(CreateGameRequestSchema.safeParse({}).success).toBe(false);
  });
});

describe('ConnectQuerySchema', () => {
  it('accepts host and player queries', () => {
    expect(ConnectQuerySchema.parse({ role: 'host', gameId: 'g', token: 't' })).toEqual({
      role: 'host',
      gameId: 'g',
      token: 't',
    });
    expect(
      ConnectQuerySchema.parse({ role: 'player', gameId: 'g', playerId: 'p', token: 't' }),
    ).toMatchObject({ role: 'player', playerId: 'p' });
  });

  it.each([
    ['no role', { gameId: 'g', token: 't' }],
    ['player without id', { role: 'player', gameId: 'g', token: 't' }],
    ['empty token', { role: 'host', gameId: 'g', token: '' }],
    ['unknown role', { role: 'admin', gameId: 'g', token: 't' }],
  ])('rejects %s', (_label, input) => {
    expect(ConnectQuerySchema.safeParse(input).success).toBe(false);
  });
});
