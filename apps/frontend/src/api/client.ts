import {
  isMediaContentType,
  MEDIA_MAX_BYTES,
  mediaKindOf,
  type AddLibraryEntryRequest,
  type ApiError,
  type ApiErrorCode,
  type CreateGameResponse,
  type JoinGameRequest,
  type JoinGameResponse,
  type LibraryEntry,
  type QuizInput,
  type QuizSummaryResponse,
  type UploadUrlResponse,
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
  /** Replaces the whole quiz. Games already started keep the version they started with. */
  updateQuiz(hostKey: string, quizId: string, quiz: QuizInput): Promise<QuizSummaryResponse>;
  createGame(hostKey: string, quizId: string): Promise<CreateGameResponse>;
  /** Uploads a GIF/picture or song clip and returns its media key for the quiz. */
  uploadMedia(hostKey: string, file: File): Promise<string>;
  listLibrary(hostKey: string): Promise<LibraryEntry[]>;
  addLibraryEntry(hostKey: string, entry: AddLibraryEntryRequest): Promise<LibraryEntry>;
  /** Removes the entry from the library; quizzes already using the file keep it. */
  deleteLibraryEntry(hostKey: string, entry: Pick<LibraryEntry, 'folder' | 'name'>): Promise<void>;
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

  async function uploadMedia(hostKey: string, file: File): Promise<string> {
    // Checked here for a friendly message; the server and S3 enforce the same limits.
    if (!isMediaContentType(file.type)) {
      throw new ApiRequestError(
        400,
        'VALIDATION',
        'Use a GIF, PNG, JPEG or WebP image, or an MP3, M4A or OGG clip.',
      );
    }
    const maxBytes = MEDIA_MAX_BYTES[mediaKindOf(file.type)];
    if (file.size > maxBytes) {
      throw new ApiRequestError(
        400,
        'VALIDATION',
        `That file is too big (max ${String(maxBytes / 1024 / 1024)} MB).`,
      );
    }
    const target = await call<UploadUrlResponse>('/media/upload-url', {
      method: 'POST',
      hostKey,
      body: JSON.stringify({ contentType: file.type, sizeBytes: file.size }),
    });
    // A presigned POST: the signed fields first, the file last (S3 ignores fields after it).
    const form = new FormData();
    for (const [name, value] of Object.entries(target.fields)) form.append(name, value);
    form.append('file', file);
    let res: Response;
    try {
      res = await fetchImpl(target.url, { method: 'POST', body: form });
    } catch {
      throw new ApiRequestError(0, 'NETWORK', "Couldn't upload the file. Check your connection.");
    }
    if (!res.ok) throw new ApiRequestError(res.status, 'INTERNAL', 'The upload was refused.');
    return target.key;
  }

  return {
    uploadMedia,
    listLibrary: async (hostKey) =>
      (await call<{ entries: LibraryEntry[] }>('/media/library', { hostKey })).entries,
    addLibraryEntry: (hostKey, entry) =>
      call('/media/library', { method: 'POST', hostKey, body: JSON.stringify(entry) }),
    deleteLibraryEntry: async (hostKey, { folder, name }) => {
      await call<unknown>('/media/library/delete', {
        method: 'POST',
        hostKey,
        body: JSON.stringify({ folder, name }),
      });
    },
    joinGame: (request) => call('/games/join', { method: 'POST', body: JSON.stringify(request) }),
    listQuizzes: async (hostKey) =>
      (await call<{ quizzes: QuizSummaryResponse[] }>('/quizzes', { hostKey })).quizzes,
    getQuiz: (hostKey, quizId) => call(`/quizzes/${encodeURIComponent(quizId)}`, { hostKey }),
    createQuiz: (hostKey, quiz) =>
      call('/quizzes', { method: 'POST', hostKey, body: JSON.stringify(quiz) }),
    updateQuiz: (hostKey, quizId, quiz) =>
      call(`/quizzes/${encodeURIComponent(quizId)}`, {
        method: 'PUT',
        hostKey,
        body: JSON.stringify(quiz),
      }),
    createGame: (hostKey, quizId) =>
      call('/games', { method: 'POST', hostKey, body: JSON.stringify({ quizId }) }),
  };
}
