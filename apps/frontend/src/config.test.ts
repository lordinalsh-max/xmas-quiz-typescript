import { describe, expect, it, jest } from '@jest/globals';
import { fakeResponse } from '../test/fakeResponse.ts';
import { loadConfig } from './config.ts';

const fetchReturning = (status: number, body: unknown) =>
  jest.fn<typeof fetch>(() => Promise.resolve(fakeResponse(status, body)));

describe('loadConfig', () => {
  it('loads and validates /config.json without caching it', async () => {
    const fetchMock = fetchReturning(200, {
      httpApiUrl: 'https://api.example',
      wsUrl: 'wss://ws.example/live',
    });
    await expect(loadConfig(fetchMock)).resolves.toEqual({
      httpApiUrl: 'https://api.example',
      wsUrl: 'wss://ws.example/live',
    });
    expect(fetchMock).toHaveBeenCalledWith('/config.json', { cache: 'no-store' });
  });

  it('rejects a config with a non-WebSocket URL', async () => {
    await expect(
      loadConfig(fetchReturning(200, { httpApiUrl: 'https://a', wsUrl: 'https://b' })),
    ).rejects.toThrow();
  });

  it('fails clearly when config.json is missing', async () => {
    await expect(loadConfig(fetchReturning(404, {}))).rejects.toThrow('HTTP 404');
  });
});
