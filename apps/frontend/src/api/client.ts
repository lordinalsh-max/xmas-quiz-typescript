import type {
  ApiError,
  ApiErrorCode,
  CreateGameResponse,
  JoinGameRequest,
  JoinGameResponse,
  QuizInput,
  QuizSummaryResponse,
} from '@xmas-quiz/shared';

/** A failed API call, with the server's error code when it sent one. */
export class ApiRequestError extends Error {
  override readonly name = 'ApiRequestError';
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode | 'NETWORK',
    message: string,
  ) {
    super(message);
  }
}

export interface QuizDetail extends QuizSummaryResponse {
  readonly quiz: QuizInput;
}

/** Everything the UI calls over HTTP. An interface, so tests can supply a fake. */
export interface ApiClient {
  joinGame(request: JoinGameRequest): Promise<JoinGameResponse>;
  listQuizzes(hostKey: string): Promise<QuizSummaryResponse[]>;
  getQuiz(hostKey: string, quizId: string): Promise<QuizDetail>;
  createQuiz(hostKey: string, quiz: QuizInput): Promise<QuizSummaryResponse>;
  createGame(hostKey: string, quizId: string): Promise<CreateGameResponse>;
}

export function createApiClient(baseUrl: string, fetchImpl: typeof fetch = fetch): ApiClient {
  async function call<T>(path: string, init: RequestInit & { hostKey?: string } = {}): Promise<T> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (init.hostKey !== undefined) headers['x-host-key'] = init.hostKey;
    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl}${path}`, { ...init, headers });
    } catch {
      throw new ApiRequestError(
        0,
        'NETWORK',
        "Can't reach the quiz server. Check your connection.",
      );
    }
    const body: unknown = await res.json().catch(() => undefined);
    if (!res.ok) {
      const error = (body as Partial<ApiError> | undefined)?.error;
      throw new ApiRequestError(
        res.status,
        error?.code ?? 'INTERNAL',
        error?.message ?? 'Something went wrong.',
      );
    }
    // The server is ours and its types are shared, so the body is trusted to match T.
    return body as T;
  }

  return {
    joinGame: (request) => call('/games/join', { method: 'POST', body: JSON.stringify(request) }),
    listQuizzes: async (hostKey) =>
      (await call<{ quizzes: QuizSummaryResponse[] }>('/quizzes', { hostKey })).quizzes,
    getQuiz: (hostKey, quizId) => call(`/quizzes/${encodeURIComponent(quizId)}`, { hostKey }),
    createQuiz: (hostKey, quiz) =>
      call('/quizzes', { method: 'POST', hostKey, body: JSON.stringify(quiz) }),
    createGame: (hostKey, quizId) =>
      call('/games', { method: 'POST', hostKey, body: JSON.stringify({ quizId }) }),
  };
}
