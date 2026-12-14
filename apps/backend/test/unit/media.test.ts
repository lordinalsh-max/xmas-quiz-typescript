import { describe, expect, it } from 'vitest';
import { MEDIA_MAX_BYTES } from '@xmas-quiz/shared';
import { planUpload } from '../../src/domain/media.ts';

describe('planUpload', () => {
  it('puts images under media/ with the right extension and limit', () => {
    expect(planUpload('image/gif', 'abc-123')).toEqual({
      key: 'media/abc-123.gif',
      contentType: 'image/gif',
      maxBytes: MEDIA_MAX_BYTES.image,
    });
  });

  it('gives audio clips the audio limit', () => {
    expect(planUpload('audio/mpeg', 'x')).toMatchObject({
      key: 'media/x.mp3',
      maxBytes: MEDIA_MAX_BYTES.audio,
    });
  });
});
