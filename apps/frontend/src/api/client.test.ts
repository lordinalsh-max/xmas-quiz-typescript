import { describe, expect, it, jest } from '@jest/globals';
import { fakeResponse } from '../../test/fakeResponse.ts';
import { ApiRequestError, createApiClient } from './client.ts';

const response = fakeResponse;

function client(reply: Response | Error) {
  const fetchMock = jest.fn<typeof fetch>(() =>
    reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply),
  );
  return { api: createApiClient('https://api.example', fetchMock), fetchMock };
}

describe('API client', () => {
  it('posts a join request as JSON without a host key', async () => {
    const { api, fetchMock } = client(
      response(200, { gameId: 'g', playerId: 'p', playerToken: 't', name: 'Nan' }),
    );
    await expect(api.joinGame({ joinCode: 'ACDEF', name: 'Nan' })).resolves.toMatchObject({
      gameId: 'g',
    });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.example/games/join');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({ 'content-type': 'application/json' });
    expect(init?.body).toBe(JSON.stringify({ joinCode: 'ACDEF', name: 'Nan' }));
  });

  it('sends the host passphrase header on host calls and unwraps the quiz list', async () => {
    const { api, fetchMock } = client(response(200, { quizzes: [{ quizId: 'q1' }] }));
    await expect(api.listQuizzes('secret')).resolves.toEqual([{ quizId: 'q1' }]);
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({
      'content-type': 'application/json',
      'x-host-key': 'secret',
    });
  });

  it('escapes path parameters', async () => {
    const { api, fetchMock } = client(response(200, {}));
    await api.getQuiz('k', 'a/b');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.example/quizzes/a%2Fb');
  });

  it('sends an edited quiz as a PUT to that quiz', async () => {
    const { api, fetchMock } = client(response(200, { quizId: 'q1' }));
    const quiz = { title: 'T', rounds: [] };
    await api.updateQuiz('k', 'q1', quiz);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.example/quizzes/q1');
    expect(init?.method).toBe('PUT');
    expect(init?.body).toBe(JSON.stringify(quiz));
  });

  it("turns an error response into ApiRequestError with the server's code and message", async () => {
    const { api } = client(response(409, { error: { code: 'NAME_TAKEN', message: 'Taken' } }));
    await expect(api.joinGame({ joinCode: 'ACDEF', name: 'Nan' })).rejects.toEqual(
      new ApiRequestError(409, 'NAME_TAKEN', 'Taken'),
    );
  });

  it('copes with an error response that is not JSON', async () => {
    const { api } = client(fakeResponse(502, '<html>Bad gateway</html>'));
    await expect(api.listQuizzes('k')).rejects.toMatchObject({ status: 502, code: 'INTERNAL' });
  });

  it('reports a network failure in plain language', async () => {
    const { api } = client(new TypeError('Failed to fetch'));
    await expect(api.listQuizzes('k')).rejects.toMatchObject({
      status: 0,
      code: 'NETWORK',
      message: expect.stringContaining("Can't reach") as unknown,
    });
  });

  describe('uploadMedia', () => {
    const gif = () => new File(['GIF89a'], 'elf.gif', { type: 'image/gif' });

    it('asks for a signed form, then posts the fields and the file to it', async () => {
      const fetchMock = jest
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          response(200, {
            key: 'media/k.gif',
            url: 'https://bucket.example/',
            fields: { key: 'media/k.gif', 'Content-Type': 'image/gif' },
          }),
        )
        .mockResolvedValueOnce(response(204, undefined));
      const api = createApiClient('https://api.example', fetchMock);

      await expect(api.uploadMedia('secret', gif())).resolves.toBe('media/k.gif');

      const [signUrl, signInit] = fetchMock.mock.calls[0] ?? [];
      expect(signUrl).toBe('https://api.example/media/upload-url');
      expect(signInit?.body).toBe(JSON.stringify({ contentType: 'image/gif', sizeBytes: 6 }));
      const [uploadUrl, uploadInit] = fetchMock.mock.calls[1] ?? [];
      expect(uploadUrl).toBe('https://bucket.example/');
      const form = uploadInit?.body as FormData;
      expect([...form.keys()]).toEqual(['key', 'Content-Type', 'file']);
    });

    it('refuses unsupported files without calling the server', async () => {
      const { api, fetchMock } = client(response(200, {}));
      const svg = new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' });
      await expect(api.uploadMedia('k', svg)).rejects.toMatchObject({ code: 'VALIDATION' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('reports a refused upload', async () => {
      const fetchMock = jest
        .fn<typeof fetch>()
        .mockResolvedValueOnce(response(200, { key: 'media/k.gif', url: 'https://b/', fields: {} }))
        .mockResolvedValueOnce(response(403, {}));
      const api = createApiClient('https://api.example', fetchMock);
      await expect(api.uploadMedia('k', gif())).rejects.toBeInstanceOf(ApiRequestError);
    });
  });
});
