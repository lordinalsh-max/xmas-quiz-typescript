import { z } from 'zod';
import { AudioRefSchema, ImageRefSchema } from './media.ts';
import { LIMITS } from './quiz.ts';

/**
 * The media library: GIFs and clips uploaded once, in bulk, and reused across quizzes.
 *
 * Files are named after their answers ("Home Alone.gif", "Last Christmas - Wham!.mp3"), but
 * those names live only in this private index. The file itself is stored at a random key
 * (`media/<uuid>.<ext>`), because every phone receives the media URL: a URL containing the
 * answer would give it away. ADR 0015.
 */

export const LIBRARY_LIMITS = {
  folderMax: 40,
  nameMax: LIMITS.answerMax,
  /** Upload this many files at once on the library page. */
  uploadConcurrency: 3,
} as const;

/** Separator between a song's title and artist in its file name. */
export const SONG_NAME_SEPARATOR = ' - ';

const FolderSchema = z
  .string()
  .trim()
  .min(1, 'Required')
  .max(LIBRARY_LIMITS.folderMax)
  .refine((v) => !v.includes('/'), 'A folder name can\'t contain "/"');
const NameSchema = z
  .string()
  .trim()
  .min(1, 'Required')
  .max(LIBRARY_LIMITS.nameMax)
  .refine((v) => !v.includes('/'), 'A name can\'t contain "/"');

export const AddLibraryEntryRequestSchema = z
  .object({
    folder: FolderSchema,
    name: NameSchema,
    kind: z.enum(['image', 'audio']),
    key: z.string(),
  })
  // The key's extension must match the kind: an image entry can't point at an MP3.
  .refine(
    (e) => (e.kind === 'image' ? ImageRefSchema : AudioRefSchema).safeParse({ key: e.key }).success,
    { error: 'The file does not match the kind', path: ['key'] },
  );
export type AddLibraryEntryRequest = z.output<typeof AddLibraryEntryRequestSchema>;

export interface LibraryEntry extends AddLibraryEntryRequest {
  readonly uploadedAt: number;
}

export interface SongName {
  readonly title: string;
  /** null when the name has no " - " separator: the host must fill the artist in. */
  readonly artist: string | null;
}

/** "Last Christmas - Wham!" → title "Last Christmas", artist "Wham!". Splits on the LAST " - ". */
export function splitSongName(name: string): SongName {
  const at = name.lastIndexOf(SONG_NAME_SEPARATOR);
  if (at <= 0) return { title: name.trim(), artist: null };
  const title = name.slice(0, at).trim();
  const artist = name.slice(at + SONG_NAME_SEPARATOR.length).trim();
  return artist === '' ? { title: name.trim(), artist: null } : { title, artist };
}

/** "  Home   Alone.gif" → "Home Alone": drops the extension and tidies the spacing. */
export function libraryNameFromFile(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** What a library entry is shown as: songs as "Title by Artist". */
export function describeLibraryEntry(entry: Pick<LibraryEntry, 'kind' | 'name'>): string {
  if (entry.kind === 'image') return entry.name;
  const { title, artist } = splitSongName(entry.name);
  return artist === null ? title : `${title} by ${artist}`;
}
