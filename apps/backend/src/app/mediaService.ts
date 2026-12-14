import { z } from 'zod';
import {
  UploadUrlRequestSchema,
  isMediaContentType,
  type UploadUrlResponse,
} from '@xmas-quiz/shared';
import { planUpload } from '../domain/media.ts';
import { err, ok, type Result } from '../domain/result.ts';
import type { AppDeps } from './deps.ts';
import type { ValidationFailure } from './quizService.ts';

export class MediaService {
  constructor(private readonly deps: Pick<AppDeps, 'media' | 'ids'>) {}

  /** Validates the host's request, then asks the store for a signed upload form. */
  async uploadUrl(body: unknown): Promise<Result<UploadUrlResponse, ValidationFailure>> {
    const parsed = UploadUrlRequestSchema.safeParse(body);
    // The schema's refine already checked the type; the extra test narrows it for the compiler.
    if (!parsed.success || !isMediaContentType(parsed.data.contentType)) {
      return err({
        code: 'VALIDATION',
        message: parsed.success ? 'Unsupported file type' : z.prettifyError(parsed.error),
      });
    }
    const plan = planUpload(parsed.data.contentType, this.deps.ids.uuid());
    const upload = await this.deps.media.presignUpload(plan);
    return ok({ key: plan.key, url: upload.url, fields: upload.fields });
  }
}
