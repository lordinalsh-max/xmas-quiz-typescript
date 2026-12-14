import { z } from 'zod';

/**
 * Media (GIFs, song clips) uploaded by the host. Files live in a private S3 bucket and are
 * served by the site's own CloudFront distribution at `/media/<id>.<ext>`, so a quiz stores
 * only the key: it can never point players' browsers at someone else's server.
 *
 * `as const satisfies …` keeps the literal keys and values (so `keyof` gives a union of
 * content types) while still checking the object has the right shape.
 */
export const MEDIA_TYPES = {
  image: { 'image/gif': 'gif', 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' },
  audio: { 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' },
} as const satisfies Record<string, Record<string, string>>;

export type MediaKind = keyof typeof MEDIA_TYPES;
export type ImageContentType = keyof (typeof MEDIA_TYPES)['image'];
export type AudioContentType = keyof (typeof MEDIA_TYPES)['audio'];
export type MediaContentType = ImageContentType | AudioContentType;

export const MEDIA_MAX_BYTES: Readonly<Record<MediaKind, number>> = {
  image: 8 * 1024 * 1024,
  audio: 10 * 1024 * 1024,
};

const IMAGE_CONTENT_TYPES = Object.keys(MEDIA_TYPES.image) as ImageContentType[];
const AUDIO_CONTENT_TYPES = Object.keys(MEDIA_TYPES.audio) as AudioContentType[];
export const MEDIA_CONTENT_TYPES: readonly MediaContentType[] = [
  ...IMAGE_CONTENT_TYPES,
  ...AUDIO_CONTENT_TYPES,
];

/** Narrows a string to a content type we accept (a type predicate, like Python's TypeGuard). */
export function isMediaContentType(value: string): value is MediaContentType {
  return (MEDIA_CONTENT_TYPES as readonly string[]).includes(value);
}

export function mediaKindOf(contentType: MediaContentType): MediaKind {
  return (IMAGE_CONTENT_TYPES as readonly string[]).includes(contentType) ? 'image' : 'audio';
}

/** Every accepted content type → file extension. A union-keyed Record, so lookups can't miss. */
const EXTENSIONS: Readonly<Record<MediaContentType, string>> = {
  ...MEDIA_TYPES.image,
  ...MEDIA_TYPES.audio,
};

export function extensionFor(contentType: MediaContentType): string {
  return EXTENSIONS[contentType];
}

const extensions = (kind: MediaKind) => Object.values(MEDIA_TYPES[kind]).join('|');
/** `media/<id>.<ext>`: the id is a UUID in production; any short slug is accepted. */
const keyPattern = (kind: MediaKind) =>
  new RegExp(`^media/[A-Za-z0-9-]{1,64}\\.(${extensions(kind)})$`);

export const ImageRefSchema = z.object({
  key: z.string().regex(keyPattern('image'), 'Not an uploaded image'),
});
export const AudioRefSchema = z.object({
  key: z.string().regex(keyPattern('audio'), 'Not an uploaded audio clip'),
});
export type ImageRef = z.output<typeof ImageRefSchema>;
export type AudioRef = z.output<typeof AudioRefSchema>;

/** Same-origin path the browser loads a media key from. */
export function mediaUrl(key: string): string {
  return `/${key}`;
}

// ---------- Upload API: POST /media/upload-url ----------

export const UploadUrlRequestSchema = z
  .object({
    contentType: z.string().refine(isMediaContentType, 'Unsupported file type'),
    sizeBytes: z.number().int().positive(),
  })
  .refine(
    (r) =>
      isMediaContentType(r.contentType) &&
      r.sizeBytes <= MEDIA_MAX_BYTES[mediaKindOf(r.contentType)],
    {
      error: 'File is too large',
      path: ['sizeBytes'],
    },
  );
export type UploadUrlRequest = z.input<typeof UploadUrlRequestSchema>;

/**
 * An S3 presigned POST: the browser sends a multipart form to `url` with every entry of
 * `fields` followed by the file. S3 checks the signed policy (size, content type, key).
 */
export interface UploadUrlResponse {
  readonly key: string;
  readonly url: string;
  readonly fields: Readonly<Record<string, string>>;
}
