import { describe, expect, it } from 'vitest';
import {
  AudioRefSchema,
  extensionFor,
  ImageRefSchema,
  isMediaContentType,
  MEDIA_MAX_BYTES,
  mediaKindOf,
  mediaUrl,
  UploadUrlRequestSchema,
} from '../src/media.ts';
import { QuestionSchema } from '../src/quiz.ts';

const KEY = 'media/0b6f3c1e-8a52-4a8f-9a0e-5f7d2c1b9e44.gif';

describe('media content types', () => {
  it.each([
    ['image/gif', 'image', 'gif'],
    ['image/jpeg', 'image', 'jpg'],
    ['audio/mpeg', 'audio', 'mp3'],
    ['audio/mp4', 'audio', 'm4a'],
  ] as const)('%s is %s with extension .%s', (type, kind, ext) => {
    expect(isMediaContentType(type)).toBe(true);
    expect(mediaKindOf(type)).toBe(kind);
    expect(extensionFor(type)).toBe(ext);
  });

  it.each(['image/svg+xml', 'text/html', 'video/mp4', ''])('rejects %j', (type) => {
    expect(isMediaContentType(type)).toBe(false);
  });

  it('builds a same-origin URL from a key', () => {
    expect(mediaUrl(KEY)).toBe(`/${KEY}`);
  });
});

describe('media references', () => {
  it('accepts an uploaded image key', () => {
    expect(ImageRefSchema.parse({ key: KEY })).toEqual({ key: KEY });
  });

  it.each([
    ['an audio key as an image', 'media/abc.mp3'],
    ['a full URL', 'https://evil.example/x.gif'],
    ['a path outside media/', 'assets/index.gif'],
    ['path traversal', 'media/../index.gif'],
  ])('rejects %s', (_label, key) => {
    expect(ImageRefSchema.safeParse({ key }).success).toBe(false);
  });

  it('only accepts audio extensions for audio', () => {
    expect(AudioRefSchema.safeParse({ key: 'media/abc.mp3' }).success).toBe(true);
    expect(AudioRefSchema.safeParse({ key: KEY }).success).toBe(false);
  });

  it('lets any existing question kind carry an image', () => {
    const q = QuestionSchema.parse({
      kind: 'freeText',
      prompt: 'Which film is this?',
      acceptedAnswers: ['Elf'],
      image: { key: KEY },
    });
    expect(q.image).toEqual({ key: KEY });
  });
});

describe('UploadUrlRequestSchema', () => {
  it('accepts a supported file within the size limit', () => {
    expect(
      UploadUrlRequestSchema.safeParse({ contentType: 'image/gif', sizeBytes: 1000 }).success,
    ).toBe(true);
  });

  it.each([
    ['an unsupported type', { contentType: 'image/svg+xml', sizeBytes: 1000 }],
    ['an empty file', { contentType: 'image/gif', sizeBytes: 0 }],
    ['an oversized image', { contentType: 'image/gif', sizeBytes: MEDIA_MAX_BYTES.image + 1 }],
    ['an oversized clip', { contentType: 'audio/mpeg', sizeBytes: MEDIA_MAX_BYTES.audio + 1 }],
  ])('rejects %s', (_label, body) => {
    expect(UploadUrlRequestSchema.safeParse(body).success).toBe(false);
  });

  it('allows audio to be bigger than the image limit', () => {
    expect(
      UploadUrlRequestSchema.safeParse({
        contentType: 'audio/mpeg',
        sizeBytes: MEDIA_MAX_BYTES.image + 1,
      }).success,
    ).toBe(true);
  });
});
