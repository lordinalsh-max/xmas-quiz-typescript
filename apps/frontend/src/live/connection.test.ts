import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ServerMessage } from '@xmas-quiz/shared';
import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  ReconnectingConnection,
  connectUrl,
  parseServerMessage,
  type ConnectionStatus,
} from './connection.ts';

/** Just enough of the WebSocket API for ReconnectingConnection, driven by the test. */
class FakeSocket {
  static readonly OPEN = 1;
  static instances: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  closeCode: number | undefined;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close(code?: number) {
    this.closeCode = code;
    this.readyState = 3;
  }
  // test controls
  serverAccepts() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
}

const latest = () => {
  const s = FakeSocket.instances.at(-1);
  if (!s) throw new Error('no socket');
  return s;
};

// Every connection a test opens is closed afterwards: otherwise its window 'online' listener
// survives into the next test and reacts to that test's events.
let opened: ReconnectingConnection[] = [];

function connect() {
  const statuses: ConnectionStatus[] = [];
  const messages: ServerMessage[] = [];
  const conn = new ReconnectingConnection(
    'wss://example/live?x=1',
    { onMessage: (m) => messages.push(m), onStatus: (s) => statuses.push(s) },
    FakeSocket as unknown as typeof WebSocket,
  );
  opened.push(conn);
  return { conn, statuses, messages };
}

beforeEach(() => {
  FakeSocket.instances = [];
  opened = [];
  jest.useFakeTimers();
  jest.spyOn(Math, 'random').mockReturnValue(1); // jitter at its maximum: delay = full backoff
});
afterEach(() => {
  for (const conn of opened) conn.close();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('ReconnectingConnection', () => {
  it('asks for the full game state as soon as it connects', () => {
    const { statuses } = connect();
    latest().serverAccepts();
    expect(statuses).toEqual(['connecting', 'open']);
    expect(latest().sent).toEqual([JSON.stringify({ type: 'sync' })]);
  });

  it('delivers parsed server messages and ignores junk', () => {
    const { messages } = connect();
    latest().serverAccepts();
    latest().onmessage?.({ data: '{"type":"pong"}' });
    latest().onmessage?.({ data: 'not json' });
    latest().onmessage?.({ data: '{"no":"type"}' });
    expect(messages).toEqual([{ type: 'pong' }]);
  });

  it('refuses to send while disconnected', () => {
    const { conn } = connect();
    expect(conn.send({ type: 'ping' })).toBe(false);
    latest().serverAccepts();
    expect(conn.send({ type: 'ping' })).toBe(true);
  });

  it('reconnects with growing backoff, then resyncs', () => {
    const { statuses } = connect();
    latest().serverAccepts();

    latest().drop();
    expect(statuses.at(-1)).toBe('reconnecting');
    expect(FakeSocket.instances).toHaveLength(1);
    jest.advanceTimersByTime(499);
    expect(FakeSocket.instances).toHaveLength(1);
    jest.advanceTimersByTime(1); // first retry after 500 ms
    expect(FakeSocket.instances).toHaveLength(2);

    latest().drop(); // failed again: next wait is 1 s
    jest.advanceTimersByTime(999);
    expect(FakeSocket.instances).toHaveLength(2);
    jest.advanceTimersByTime(1);
    expect(FakeSocket.instances).toHaveLength(3);

    latest().serverAccepts();
    expect(statuses.at(-1)).toBe('open');
    expect(latest().sent).toEqual([JSON.stringify({ type: 'sync' })]);
  });

  it('caps the backoff at 15 seconds', () => {
    connect();
    for (let i = 0; i < 10; i += 1) {
      latest().drop();
      jest.advanceTimersByTime(15_000);
    }
    const before = FakeSocket.instances.length;
    latest().drop();
    jest.advanceTimersByTime(14_999);
    expect(FakeSocket.instances).toHaveLength(before);
    jest.advanceTimersByTime(1);
    expect(FakeSocket.instances).toHaveLength(before + 1);
  });

  it('reconnects immediately when the device comes back online', () => {
    connect();
    latest().drop();
    expect(FakeSocket.instances).toHaveLength(1);
    window.dispatchEvent(new Event('online'));
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it('stops for good when closed by the app', () => {
    const { conn, statuses } = connect();
    latest().serverAccepts();
    conn.close();
    expect(latest().closeCode).toBe(1000);
    expect(statuses.at(-1)).toBe('closed');
    latest().onclose?.();
    window.dispatchEvent(new Event('online'));
    jest.advanceTimersByTime(60_000);
    expect(FakeSocket.instances).toHaveLength(1);
  });
});

describe('heartbeat', () => {
  const PING = JSON.stringify({ type: 'ping' });
  const pings = (s: FakeSocket) => s.sent.filter((m) => m === PING).length;

  function setVisibility(state: DocumentVisibilityState) {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
    document.dispatchEvent(new Event('visibilitychange'));
  }
  afterEach(() => {
    Reflect.deleteProperty(document, 'visibilityState'); // back to jsdom's own value
  });

  it('pings every minute while connected, well inside the 10-minute idle timeout', () => {
    connect();
    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 3);
    expect(pings(latest())).toBe(0); // not before the socket is open

    latest().serverAccepts();
    for (let i = 1; i <= 12; i += 1) {
      jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
      latest().onmessage?.({ data: '{"type":"pong"}' });
    }
    expect(pings(latest())).toBe(12);
    expect(FakeSocket.instances).toHaveLength(1); // answered every time: same socket
  });

  it('replaces a socket that stops answering (half-open after a network switch)', () => {
    const { statuses } = connect();
    const dead = latest();
    dead.serverAccepts();

    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS); // ping, no reply, no close event
    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS - 1);
    expect(FakeSocket.instances).toHaveLength(1);
    jest.advanceTimersByTime(1);
    expect(dead.closeCode).toBe(4000);
    expect(statuses.at(-1)).toBe('reconnecting');

    jest.advanceTimersByTime(500); // shortest backoff
    expect(FakeSocket.instances).toHaveLength(2);
    latest().serverAccepts();
    expect(latest().sent).toEqual([JSON.stringify({ type: 'sync' })]);

    dead.onclose?.(); // the dead socket's close finally arrives: ignored
    jest.advanceTimersByTime(15_000);
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it('treats any server message as a reply, not only pong', () => {
    connect();
    latest().serverAccepts();
    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
    latest().onmessage?.({ data: '{"type":"game.state"}' });
    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS * 2);
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it('checks the socket at once when the phone wakes up', () => {
    connect();
    latest().serverAccepts();
    setVisibility('hidden');
    expect(pings(latest())).toBe(0);
    setVisibility('visible');
    expect(pings(latest())).toBe(1);
    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS);
    expect(latest().closeCode).toBe(4000);
  });

  it('stops pinging after the app closes the connection', () => {
    const { conn } = connect();
    latest().serverAccepts();
    conn.close();
    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 5);
    expect(pings(latest())).toBe(0);
  });
});

describe('helpers', () => {
  it('builds the connect URL with the credentials as query parameters', () => {
    expect(connectUrl('wss://x/live', { role: 'host', gameId: 'g 1', token: 't&1' })).toBe(
      'wss://x/live?role=host&gameId=g+1&token=t%261',
    );
  });

  it('parses only well-formed messages', () => {
    expect(parseServerMessage(42)).toBeNull();
    expect(parseServerMessage('{"type":"pong"}')).toEqual({ type: 'pong' });
  });
});
