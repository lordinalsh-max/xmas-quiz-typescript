import type { AppDeps } from '../app/deps.ts';
import { GameService } from '../app/gameService.ts';
import { getDeps } from './composition.ts';
import {
  apiError,
  header,
  json,
  readJsonBody,
  withErrorHandling,
  type HttpEvent,
  type HttpResult,
} from './http.ts';

/** POST /games — host only. Returns the join code and the host's secret token. */
export function createCreateGameHandler(deps: () => AppDeps) {
  return async (event: HttpEvent): Promise<HttpResult> => {
    const d = deps();
    return withErrorHandling(d.log, async () => {
      if (!(await d.hostKey.verify(header(event, 'x-host-key')))) {
        return apiError(401, 'UNAUTHORISED', 'Host passphrase required.');
      }
      const body = readJsonBody(event);
      if (!body.ok) return apiError(400, 'VALIDATION', 'Body must be JSON.');

      const result = await new GameService(d).create(body.value);
      if (result.ok) return json(201, result.value);
      switch (result.error.code) {
        case 'VALIDATION':
          return apiError(400, 'VALIDATION', result.error.message);
        case 'QUIZ_NOT_FOUND':
          return apiError(404, 'NOT_FOUND', 'No such quiz.');
      }
    });
  };
}

export const handler = createCreateGameHandler(getDeps);
