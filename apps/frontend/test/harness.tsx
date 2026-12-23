import { jest } from '@jest/globals';
import { render } from '@testing-library/react';
import { act } from 'react';
import { MemoryRouter } from 'react-router';
import type { ClientMessage, ConnectQuery, ServerMessage } from '@xmas-quiz/shared';
import { App } from '../src/App.tsx';
import type { ApiClient } from '../src/api/client.ts';
import type {
  ConnectFn,
  ConnectionStatus,
  LiveConnection,
  LiveConnectionOptions,
} from '../src/live/connection.ts';
import { ServicesProvider, type Services } from '../src/services.tsx';
import { createSession } from '../src/session.ts';

/** A stand-in for the WebSocket: records what the UI sends and lets tests push messages in. */
export class FakeConnection implements LiveConnection {
  readonly sent: ClientMessage[] = [];
  connected = true;
  closed = false;

  constructor(
    readonly query: ConnectQuery,
    private readonly options: LiveConnectionOptions,
  ) {}

  send(message: ClientMessage): boolean {
    if (!this.connected) return false;
    this.sent.push(message);
    return true;
  }

  close(): void {
    this.closed = true;
  }

  /** Deliver a server message, wrapped in act() so React finishes re-rendering. */
  receive(message: ServerMessage): void {
    act(() => this.options.onMessage(message));
  }

  status(status: ConnectionStatus): void {
    act(() => this.options.onStatus(status));
  }
}

/** Every API method is a jest mock; tests set the responses they need. */
export function fakeApi(): { [K in keyof ApiClient]: jest.MockedFunction<ApiClient[K]> } {
  return {
    joinGame: jest.fn<ApiClient['joinGame']>(),
    listQuizzes: jest.fn<ApiClient['listQuizzes']>(),
    getQuiz: jest.fn<ApiClient['getQuiz']>(),
    createQuiz: jest.fn<ApiClient['createQuiz']>(),
    updateQuiz: jest.fn<ApiClient['updateQuiz']>(),
    createGame: jest.fn<ApiClient['createGame']>(),
    uploadMedia: jest.fn<ApiClient['uploadMedia']>(),
    // An empty library unless a test says otherwise: every editor visit loads it.
    listLibrary: jest.fn<ApiClient['listLibrary']>().mockResolvedValue([]),
    addLibraryEntry: jest.fn<ApiClient['addLibraryEntry']>(),
    deleteLibraryEntry: jest.fn<ApiClient['deleteLibraryEntry']>(),
  };
}

export interface Harness {
  readonly api: ReturnType<typeof fakeApi>;
  readonly session: ReturnType<typeof createSession>;
  readonly connections: FakeConnection[];
  /** The most recent connection the UI opened. */
  readonly connection: () => FakeConnection;
  readonly setNow: (ms: number) => void;
}

/** Renders the real app (real router and pages) at `route`, with fakes behind the services. */
export function renderApp(
  route: string,
  setup?: (h: Harness) => void,
): Harness & ReturnType<typeof render> {
  sessionStorage.clear();
  const api = fakeApi();
  const session = createSession(sessionStorage);
  const connections: FakeConnection[] = [];
  let now = 1_000_000;
  const connect: ConnectFn = (query, options) => {
    const conn = new FakeConnection(query, options);
    connections.push(conn);
    options.onStatus('open');
    return conn;
  };
  const harness: Harness = {
    api,
    session,
    connections,
    connection: () => {
      const last = connections.at(-1);
      if (!last) throw new Error('The UI has not opened a connection');
      return last;
    },
    setNow: (ms) => {
      now = ms;
    },
  };
  setup?.(harness);

  const services: Services = { api, connect, session, now: () => now };
  const result = render(
    <ServicesProvider services={services}>
      <MemoryRouter initialEntries={[route]}>
        <App />
      </MemoryRouter>
    </ServicesProvider>,
  );
  return { ...harness, ...result };
}
