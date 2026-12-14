import {
  extensionFor,
  MEDIA_MAX_BYTES,
  mediaKindOf,
  type MediaContentType,
} from '@xmas-quiz/shared';

export interface UploadPlan {
  /** Where the file will live: `media/<id>.<ext>`, also its URL path on the site. */
  readonly key: string;
  readonly contentType: MediaContentType;
  /** Enforced by S3 through the signed policy, not just by this check. */
  readonly maxBytes: number;
}

/**
 * Decides the key and limits for an upload. The id comes from the server (a random UUID), so
 * a host can't choose a key that overwrites another file or escapes the `media/` prefix.
 */
export function planUpload(contentType: MediaContentType, id: string): UploadPlan {
  return {
    key: `media/${id}.${extensionFor(contentType)}`,
    contentType,
    maxBytes: MEDIA_MAX_BYTES[mediaKindOf(contentType)],
  };
}
