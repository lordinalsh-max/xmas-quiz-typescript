import { describe, expect, it } from 'vitest';
import { HOST_COMMANDS, parseClientMessage, type ClientMessage } from '../src/protocol.ts';

describe('parseClientMessage', () => {
  // Typing the cases as ClientMessage means a typo in a fixture is a compile error.
  it.each<ClientMessage>([
    { type: 'sync' },
    { type: 'ping' },
    { type: 'player.submitAnswer', questionIndex: 3, answer: { kind: 'choice', choiceIndex: 1 } },
    { type: 'player.submitAnswer', questionIndex: 0, answer: { kind: 'text', text: 'Rudolph' } },
    {
      type: 'player.submitAnswer',
      questionIndex: 2,
      answer: { kind: 'song', title: 'Last Christmas', artist: '' },
    },
    ...HOST_COMMANDS.map((command): ClientMessage => ({ type: 'host.command', command })),
  ])('accepts %j', (message) => {
    expect(parseClientMessage(JSON.stringify(message))).toEqual(message);
  });

  it.each([
    ['missing body', undefined],
    ['invalid JSON', '{nope'],
    ['JSON that is not an object', '42'],
    ['unknown type', '{"type":"hack"}'],
    ['unknown host command', '{"type":"host.command","command":"giveMePoints"}'],
    [
      'negative question index',
      '{"type":"player.submitAnswer","questionIndex":-1,"answer":{"kind":"choice","choiceIndex":0}}',
    ],
    [
      'over-long text answer',
      JSON.stringify({
        type: 'player.submitAnswer',
        questionIndex: 0,
        answer: { kind: 'text', text: 'x'.repeat(101) },
      }),
    ],
    [
      'song answer without an artist field',
      '{"type":"player.submitAnswer","questionIndex":0,"answer":{"kind":"song","title":"x"}}',
    ],
  ])('returns null for %s', (_label, raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });

  it('strips unknown properties instead of passing them through', () => {
    expect(parseClientMessage('{"type":"ping","admin":true}')).toEqual({ type: 'ping' });
  });
});
