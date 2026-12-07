import type { ClientMessage, ConnectQuery, ServerMessage } from '@xmas-quiz/shared';

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

/** What the UI needs from a live connection. Tests substitute a fake (test/fakes.ts). */
export interface LiveConnection {
  /** Returns false if the message couldn't be sent because the socket isn't open. */
  send(message: ClientMessage): boolean;
  close(): void;
}

export interface LiveConnectionOptions {
  readonly onMessage: (message: ServerMessage) => void;
  readonly onStatus: (status: ConnectionStatus) => void;
}

export type ConnectFn = (query: ConnectQuery, options: LiveConnectionOptions) => LiveConnection;

const BACKOFF_MS = [500, 1_000, 2_000, 4_000, 8_000, 15_000];

/**
 * Heartbeat. API Gateway closes a WebSocket after 10 minutes without traffic, and a phone that
 * switches networks can leave a "half-open" socket that never fires `close`. Sending `ping`
 * every minute keeps the connection busy, and if nothing at all comes back within the timeout
 * the socket is treated as dead and replaced. Any server message counts as proof of life.
 */
export const HEARTBEAT_INTERVAL_MS = 60_000;
export const HEARTBEAT_TIMEOUT_MS = 10_000;

/**
 * A WebSocket that keeps itself connected. Phones lock, switch from Wi-Fi to 4G and sleep
 * tabs; the socket will drop, and that is normal rather than an error. On every (re)connect
 * the client sends `sync` and the server replies with the full game state, so nothing is lost
 * between connections — the server never assumes a message was delivered.
 */
export class ReconnectingConnection implements LiveConnection {
  private socket: WebSocket | undefined;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private closedByUser = false;
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private pongTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly url: string,
    private readonly options: LiveConnectionOptions,
    private readonly WebSocketImpl: typeof WebSocket = WebSocket,
  ) {
    this.open();
    // When a phone wakes up or gets signal back, reconnect now instead of waiting out a backoff.
    globalThis.addEventListener('online', this.reconnectNow);
    globalThis.document.addEventListener('visibilitychange', this.onVisibility);
  }

  send(message: ClientMessage): boolean {
    if (this.socket?.readyState !== this.WebSocketImpl.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  close(): void {
    this.closedByUser = true;
    clearTimeout(this.retryTimer);
    this.stopHeartbeat();
    globalThis.removeEventListener('online', this.reconnectNow);
    globalThis.document.removeEventListener('visibilitychange', this.onVisibility);
    this.socket?.close(1000, 'Leaving');
    this.options.onStatus('closed');
  }

  private open(): void {
    this.options.onStatus(this.attempt === 0 ? 'connecting' : 'reconnecting');
    const socket = new this.WebSocketImpl(this.url);
    this.socket = socket;

    socket.onopen = () => {
      this.attempt = 0;
      this.options.onStatus('open');
      socket.send(JSON.stringify({ type: 'sync' } satisfies ClientMessage));
      this.startHeartbeat(socket);
    };
    socket.onmessage = (event: MessageEvent) => {
      // Anything from the server shows the socket is alive.
      clearTimeout(this.pongTimer);
      const message = parseServerMessage(event.data);
      if (message) this.options.onMessage(message);
    };
    socket.onclose = () => {
      if (this.socket !== socket || this.closedByUser) return;
      this.stopHeartbeat();
      this.scheduleReconnect();
    };
  }

  private startHeartbeat(socket: WebSocket): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => this.probe(socket), HEARTBEAT_INTERVAL_MS);
  }

  /** Send `ping`; if no message at all arrives within the timeout, replace the socket. */
  private probe(socket: WebSocket): void {
    if (this.socket !== socket || socket.readyState !== this.WebSocketImpl.OPEN) return;
    socket.send(JSON.stringify({ type: 'ping' } satisfies ClientMessage));
    clearTimeout(this.pongTimer);
    this.pongTimer = setTimeout(() => this.abandon(socket), HEARTBEAT_TIMEOUT_MS);
  }

  private stopHeartbeat(): void {
    clearInterval(this.heartbeatTimer);
    clearTimeout(this.pongTimer);
  }

  /**
   * The socket stopped answering. A half-open socket may not fire `close` for minutes, so
   * forget it (its late `close` is then ignored) and reconnect after the shortest backoff.
   */
  private abandon(socket: WebSocket): void {
    if (this.socket !== socket || this.closedByUser) return;
    this.stopHeartbeat();
    this.socket = undefined;
    socket.close(4000, 'Heartbeat timeout');
    this.attempt = 0;
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    clearTimeout(this.retryTimer);
    const base = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)] ?? 15_000;
    // Jitter: 15 phones that dropped together (router restart) don't all retry at once.
    const delay = base / 2 + Math.random() * (base / 2);
    this.attempt += 1;
    this.options.onStatus('reconnecting');
    this.retryTimer = setTimeout(() => this.open(), delay);
  }

  private readonly reconnectNow = (): void => {
    if (this.closedByUser || this.socket?.readyState === this.WebSocketImpl.OPEN) return;
    clearTimeout(this.retryTimer);
    this.attempt = 0;
    this.open();
  };

  private readonly onVisibility = (): void => {
    if (globalThis.document.visibilityState !== 'visible') return;
    // A phone that slept may hold a socket that looks open but is dead: check it now.
    if (this.socket?.readyState === this.WebSocketImpl.OPEN) this.probe(this.socket);
    else this.reconnectNow();
  };
}

/** Server messages come from our own backend, so a light structural check is enough. */
export function parseServerMessage(data: unknown): ServerMessage | null {
  if (typeof data !== 'string') return null;
  try {
    const parsed: unknown = JSON.parse(data);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'type' in parsed &&
      typeof parsed.type === 'string'
    ) {
      return parsed as ServerMessage;
    }
  } catch {
    // fall through
  }
  return null;
}

export function connectUrl(wsUrl: string, query: ConnectQuery): string {
  const params = new URLSearchParams(Object.entries(query));
  return `${wsUrl}?${params.toString()}`;
}

export function createConnectFn(wsUrl: string): ConnectFn {
  return (query, options) => new ReconnectingConnection(connectUrl(wsUrl, query), options);
}
