import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { MediaStore, PresignedUpload } from '../ports.ts';

interface PendingUpload {
  readonly key: string;
  readonly contentType: string;
  readonly maxBytes: number;
  readonly expiresAt: number;
}

const UPLOAD_WINDOW_MS = 5 * 60 * 1000;
const KEY = /^media\/[A-Za-z0-9-]{1,64}\.[a-z0-9]{2,4}$/;

/**
 * Local stand-in for S3 presigned POST: `presignUpload` hands out a one-time token, and the
 * dev server's /media-upload route accepts a form only if the token, key, Content-Type and
 * size all match, as S3 would check the signed policy. Files are saved under `.media/`.
 */
export class LocalMediaStore implements MediaStore {
  private readonly pending = new Map<string, PendingUpload>();

  constructor(
    private readonly dir: string,
    private readonly uploadUrl: string,
  ) {}

  presignUpload(plan: {
    key: string;
    contentType: string;
    maxBytes: number;
  }): Promise<PresignedUpload> {
    const token = randomUUID();
    this.pending.set(token, { ...plan, expiresAt: Date.now() + UPLOAD_WINDOW_MS });
    return Promise.resolve({
      url: this.uploadUrl,
      fields: { key: plan.key, 'Content-Type': plan.contentType, token },
    });
  }

  /** Handles the multipart POST. Returns an HTTP status: 204 like S3, or 400/403. */
  async acceptUpload(form: FormData): Promise<number> {
    const token = form.get('token');
    const file = form.get('file');
    const upload = typeof token === 'string' ? this.pending.get(token) : undefined;
    if (!upload || upload.expiresAt < Date.now()) return 403;
    if (form.get('key') !== upload.key || form.get('Content-Type') !== upload.contentType) {
      return 403;
    }
    if (!(file instanceof Blob) || file.size === 0 || file.size > upload.maxBytes) return 400;
    this.pending.delete(token as string);
    const target = this.pathFor(upload.key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, Buffer.from(await file.arrayBuffer()));
    await writeFile(`${target}.type`, upload.contentType);
    return 204;
  }

  /** Reads an uploaded file for GET /media/*, or null if there isn't one. */
  async read(key: string): Promise<{ body: Buffer; contentType: string } | null> {
    if (!KEY.test(key)) return null;
    try {
      const target = this.pathFor(key);
      const [body, contentType] = await Promise.all([
        readFile(target),
        readFile(`${target}.type`, 'utf8'),
      ]);
      return { body, contentType };
    } catch {
      return null;
    }
  }

  private pathFor(key: string): string {
    return path.join(this.dir, ...key.split('/'));
  }
}
