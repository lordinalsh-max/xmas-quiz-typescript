import type { AppDeps } from '../app/deps.ts';
import { GameService } from '../app/gameService.ts';
import { getDeps } from './composition.ts';
import {
  apiError,
  json,
  readJsonBody,
  withErrorHandling,
  type HttpEvent,
  type HttpResult,
} from './http.ts';

/** POST /games/join — public: no accounts, just a join code and a name. */
export function createJoinGameHandler(deps: () => AppDeps) {
  return async (event: HttpEvent): Promise<HttpResult> => {
    const d = deps();
    return withErrorHandling(d.log, async () => {
      const body = readJsonBody(event);
      if (!body.ok) return apiError(400, 'VALIDATION', 'Body must be JSON.');

      const result = await new GameService(d).join(body.value);
      if (result.ok) return json(200, result.value);

      // Messages are written for the person holding the phone.
      switch (result.error.code) {
        case 'VALIDATION':
          return apiError(400, 'VALIDATION', result.error.message);
        case 'CODE_NOT_FOUND':
        case 'GAME_NOT_FOUND':
          return apiError(404, 'CODE_NOT_FOUND', "We couldn't find a game with that code.");
        case 'NAME_TAKEN':
          return apiError(409, 'NAME_TAKEN', 'Someone is already using that name — try another.');
        case 'GAME_FULL':
          return apiError(409, 'GAME_FULL', 'This game is full.');
        case 'GAME_FINISHED':
          return apiError(410, 'GAME_FINISHED', 'This game has already finished.');
      }
    });
  };
}

export const handler = createJoinGameHandler(getDeps);
