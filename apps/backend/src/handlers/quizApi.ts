import { S3MediaStore } from '../adapters/s3MediaStore.ts';
import { MediaService } from '../app/mediaService.ts';
import { QuizService } from '../app/quizService.ts';
import type { AppDeps } from '../app/deps.ts';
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

/** POST /quizzes · GET /quizzes · GET /quizzes/{quizId} · POST /media/upload-url — host only. */
export function createQuizApiHandler(deps: () => AppDeps) {
  return async (event: HttpEvent): Promise<HttpResult> => {
    const d = deps();
    return withErrorHandling(d.log, async () => {
      if (!(await d.hostKey.verify(header(event, 'x-host-key')))) {
        return apiError(401, 'UNAUTHORISED', 'Host passphrase required.');
      }
      const service = new QuizService(d);

      switch (event.routeKey) {
        case 'POST /quizzes': {
          const body = readJsonBody(event);
          if (!body.ok) return apiError(400, 'VALIDATION', 'Body must be JSON.');
          const created = await service.create(body.value);
          return created.ok
            ? json(201, created.value)
            : apiError(400, 'VALIDATION', created.error.message);
        }
        case 'GET /quizzes':
          return json(200, { quizzes: await service.list() });
        case 'GET /quizzes/{quizId}': {
          const quizId = event.pathParameters?.['quizId'];
          const quiz = quizId ? await service.get(quizId) : null;
          return quiz ? json(200, quiz) : apiError(404, 'NOT_FOUND', 'No such quiz.');
        }
        case 'POST /media/upload-url': {
          const body = readJsonBody(event);
          if (!body.ok) return apiError(400, 'VALIDATION', 'Body must be JSON.');
          const upload = await new MediaService(d).uploadUrl(body.value);
          return upload.ok
            ? json(200, upload.value)
            : apiError(400, 'VALIDATION', upload.error.message);
        }
        default:
          return apiError(404, 'NOT_FOUND', 'No such route.');
      }
    });
  };
}

export const handler = createQuizApiHandler(() =>
  getDeps({ mediaStore: (bucket) => new S3MediaStore(bucket) }),
);
