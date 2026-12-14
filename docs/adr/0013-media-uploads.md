# 0013 – Quiz media: uploaded to our own S3, served same-origin

- Status: Accepted
- Date: 2026-12-14

## Context

New question styles need media: "which film is this?" shows a GIF, and "name that tune" plays a
short song clip (Phase 9). The host adds these while writing a quiz. The site has a strict
Content Security Policy (`img-src 'self' data:`, no `media-src`), and the quiz is played once a
year on one evening, when a broken link can't be fixed in time.

## Options considered

| Option                                                                | Pros                                                                                                  | Cons                                                                                |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **A. Upload to a private S3 bucket, served by the site's CloudFront** | Same origin, so the CSP only gains `media-src 'self'`; files can't vanish; clips can be trimmed first | New bucket, upload endpoint and IAM; the host's browser talks to S3 directly        |
| B. Store external URLs (Giphy, YouTube, ...)                          | Nothing to host                                                                                       | CSP must allow third-party hosts; links rot; players' phones contact third parties  |
| C. Upload through the API (Lambda receives the file)                  | No S3 CORS                                                                                            | API Gateway's 10 MB payload limit and base64 overhead; Lambda pays for the transfer |

For direct uploads, **presigned POST** was chosen over presigned PUT: a POST policy carries
conditions S3 enforces (exact key, exact `Content-Type`, `content-length-range`). A PUT URL
can't limit size.

## Decision

**Option A.** `POST /media/upload-url` (host passphrase required) validates the content type
and size against the shared limits, picks the key `media/<uuid>.<ext>` itself and returns a
presigned POST valid for 5 minutes. The browser posts the file to the bucket's regional
endpoint (allowed in `connect-src` and by the bucket's CORS rule). CloudFront serves
`/media/*` from the bucket through the same Origin Access Control as the site, cached as
immutable since keys are never reused.

A quiz stores only the **key**, validated by `ImageRefSchema`/`AudioRefSchema` in
`packages/shared/src/media.ts`; the URL is derived as `/<key>`. A quiz therefore can't point
players' browsers at another origin.

The media bucket is separate from the site bucket because the deploy runs
`aws s3 sync --delete` on the site bucket, and so that the quiz API role's `s3:PutObject` covers
media only. It is not `force_destroy`: unlike the site build, its files exist nowhere else.

Only the `quiz-api` Lambda bundles the S3 SDK: its handler passes the S3 store into
`getDeps`, so the other six functions stay ~200 KiB smaller.

Locally, `LocalMediaStore` imitates the presigned POST with a one-time token and saves files
under `apps/backend/.media/`; Vite proxies `/media` to the dev server.

## Consequences

- The permissions boundary (`infra/bootstrap/boundary.tf`) and the CI deploy roles
  (`ci_roles.tf`) gain the media bucket, so **bootstrap must be applied before live**.
- Uploaded files that end up unused (a replaced GIF, a quiz never saved) stay in the bucket.
  At family-quiz scale the cost is negligible; a cleanup job can come later if needed.
- Copyright: clips and GIFs are for a private family game. The bucket isn't listable and keys
  are unguessable, but a URL can be shared, so don't upload anything you wouldn't want seen.
