import { S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import type { MediaStore, PresignedUpload } from '../ports.ts';

/** How long the browser has to start the upload after asking for it. */
const UPLOAD_WINDOW_SECONDS = 300;

/**
 * Presigned POST rather than a presigned PUT: a POST policy can carry conditions that S3
 * enforces, here an exact key, an exact Content-Type and a maximum size. A presigned PUT URL
 * can't limit the size, so a leaked URL could be used to upload a huge file.
 */
export class S3MediaStore implements MediaStore {
  private readonly s3 = new S3Client({});

  constructor(private readonly bucket: string) {}

  async presignUpload(plan: {
    key: string;
    contentType: string;
    maxBytes: number;
  }): Promise<PresignedUpload> {
    const { url, fields } = await createPresignedPost(this.s3, {
      Bucket: this.bucket,
      Key: plan.key,
      Fields: {
        'Content-Type': plan.contentType,
        // Keys are never reused, so browsers and CloudFront may cache the file forever.
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
      Conditions: [
        ['content-length-range', 1, plan.maxBytes],
        ['eq', '$Content-Type', plan.contentType],
        ['eq', '$Cache-Control', 'public, max-age=31536000, immutable'],
      ],
      Expires: UPLOAD_WINDOW_SECONDS,
    });
    return { url, fields };
  }
}
