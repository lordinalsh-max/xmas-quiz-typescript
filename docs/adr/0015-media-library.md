# 0015 – Media library: named index, opaque file URLs

- Status: Accepted
- Date: 2026-12-14

## Context

Phases 8 and 9 upload a GIF or song clip one question at a time. Building a film or music round
means preparing dozens of files, ideally in one go, and then picking the right one for each
question. The natural way to organise them is by answer: `Films/Home Alone.gif`,
`Songs/Last Christmas - Wham!.mp3`.

Every player's phone receives the URL of the picture on screen (and could request the clip's
URL). If the served file were named after its answer, anyone who looked at the network tab, or
long-pressed the GIF and chose "Copy image address", would see the answer.

## Options considered

| Option                                                      | Pros                                                       | Cons                                                                               |
| ----------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| A. Serve files at answer-named S3 keys                      | Simple; bulk upload with `aws s3 sync`                     | **Leaks every answer** in the URL                                                  |
| B. Answer-named keys in S3, copied to a random key per quiz | Bulk upload with the CLI                                   | Needs list/copy permissions and a CLI for the family host; two copies of each file |
| **C. Random keys in S3, names in a private DynamoDB index** | No leak; reuses Phase 8 uploads and IAM; searchable in-app | New routes and a library page; bulk upload goes through the browser                |

Where the bulk upload happens:

| Option                              | Pros                                                     | Cons                                              |
| ----------------------------------- | -------------------------------------------------------- | ------------------------------------------------- |
| **In-app Media library page**       | No AWS credentials; drag a folder in; same upload checks | Browser uploads (3 at a time) instead of a sync   |
| A CLI script with admin credentials | Fast for thousands of files                              | Needs SSO sign-in and a terminal; bypasses checks |

## Decision

Option C with an in-app page.

- Files are uploaded exactly as in ADR 0013 and stored at `media/<uuid>.<ext>`.
- Each upload also adds a **library entry** `{folder, name, kind, key, uploadedAt}`: one
  DynamoDB item, PK `LIBRARY`, SK `ENTRY#<folder>#<name>` in their normalised forms (the same
  normalisation used to mark free-text answers), so "home alone" and "Home Alone" are one entry
  and re-uploading replaces it. The routes `GET /media/library`, `POST /media/library` and
  `POST /media/library/delete` need the host passphrase; players never see the index.
- Names come from file names: `Home Alone.gif` gives "Home Alone"; `Title - Artist.mp3` splits on
  the **last** " - " into title and artist.
- The editor can **choose from the library** (searchable, with entries matching the question's
  answer suggested first, using the marking rules moved into `packages/shared`) and **add
  questions from a folder** (free text or multiple choice for pictures, with other names from
  the folder as wrong answers; song questions for clips).
- Delete removes only the index entry. Quizzes keep their own copy of the key, so a quiz that
  uses a file keeps working.

## Consequences

- No new IAM or Terraform resources beyond three API routes.
- The whole library is one partition. That is fine for a family library of hundreds to a few
  thousand entries; a much larger library would need a partition per folder.
- Replaced and deleted files stay in the bucket unreferenced. At this scale the cost is
  negligible; a cleanup job could compare the bucket with the library and every quiz.
- File names are still visible to the host, who knows the answers anyway.
