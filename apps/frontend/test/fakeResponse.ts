/**
 * Jest's jsdom environment has no global Response, so tests build the small part of it the
 * code under test uses: ok, status and json().
 */
export function fakeResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () =>
      typeof body === 'string'
        ? Promise.reject(new SyntaxError('Unexpected token'))
        : Promise.resolve(body),
  } as Response;
}
