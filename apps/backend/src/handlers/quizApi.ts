import { z } from 'zod';
import { S3MediaStore } from '../adapters/s3MediaStore.ts';
import { LibraryService } from '../app/libraryService.ts';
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

/**
 * Host only: POST /quizzes · GET /quizzes · GET /quizzes/{quizId} · PUT /quizzes/{quizId} ·
 * POST /media/upload-url · GET /media/library · POST /media/library · POST /media/library/delete
 */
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
        case 'PUT /quizzes/{quizId}': {
          const body = readJsonBody(event);
          if (!body.ok) return apiError(400, 'VALIDATION', 'Body must be JSON.');
          const quizId = event.pathParameters?.['quizId'];
          if (!quizId) return apiError(404, 'NOT_FOUND', 'No such quiz.');
          const updated = await service.update(quizId, body.value);
          if (updated.ok) return json(200, updated.value);
          return updated.error.code === 'VALIDATION'
            ? apiError(400, 'VALIDATION', updated.error.message)
            : apiError(404, 'NOT_FOUND', 'No such quiz.');
        }
        case 'POST /media/upload-url': {
          const body = readJsonBody(event);
          if (!body.ok) return apiError(400, 'VALIDATION', 'Body must be JSON.');
          const upload = await new MediaService(d).uploadUrl(body.value);
          return upload.ok
            ? json(200, upload.value)
            : apiError(400, 'VALIDATION', upload.error.message);
        }
        case 'GET /media/library':
          return json(200, { entries: await new LibraryService(d).list() });
        case 'POST /media/library': {
          const body = readJsonBody(event);
          if (!body.ok) return apiError(400, 'VALIDATION', 'Body must be JSON.');
          const added = await new LibraryService(d).add(body.value);
          return added.ok
            ? json(201, added.value)
            : apiError(400, 'VALIDATION', added.error.message);
        }
        case 'POST /media/library/delete': {
          const body = readJsonBody(event);
          const target = body.ok ? RemoveEntrySchema.safeParse(body.value) : null;
          if (!target?.success) return apiError(400, 'VALIDATION', 'Give the folder and name.');
          const removed = await new LibraryService(d).remove(target.data.folder, target.data.name);
          return removed.ok
            ? { statusCode: 204 }
            : apiError(400, 'VALIDATION', removed.error.message);
        }
        default:
          return apiError(404, 'NOT_FOUND', 'No such route.');
      }
    });
  };
}

/** A body that names one library entry. */
const RemoveEntrySchema = z.object({ folder: z.string(), name: z.string() });

export const handler = createQuizApiHandler(() =>
  getDeps({ mediaStore: (bucket) => new S3MediaStore(bucket) }),
);
