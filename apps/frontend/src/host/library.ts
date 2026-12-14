import {
  matchesFreeText,
  splitSongName,
  type LibraryEntry,
  type MediaKind,
} from '@xmas-quiz/shared';

/**
 * Library entries that match one of a question's answers, using the same fuzzy rules as
 * marking: "home alone" suggests the "Home Alone" GIF. A song's name also matches on its
 * title alone ("Last Christmas" suggests "Last Christmas - Wham!").
 */
export function suggestEntries(
  entries: readonly LibraryEntry[],
  kind: MediaKind,
  answers: readonly string[],
): LibraryEntry[] {
  const given = answers.filter((a) => a.trim() !== '');
  if (given.length === 0) return [];
  return entries.filter((entry) => {
    if (entry.kind !== kind) return false;
    const names = kind === 'audio' ? [entry.name, splitSongName(entry.name).title] : [entry.name];
    return given.some((answer) => matchesFreeText(answer, names));
  });
}

/** Entries of one kind whose folder or name contains the search text (case-insensitive). */
export function searchEntries(
  entries: readonly LibraryEntry[],
  kind: MediaKind,
  search: string,
): LibraryEntry[] {
  const needle = search.trim().toLocaleLowerCase('en-GB');
  return entries.filter(
    (e) =>
      e.kind === kind &&
      (needle === '' || `${e.folder} ${e.name}`.toLocaleLowerCase('en-GB').includes(needle)),
  );
}

/** Folder names in display order, each once. */
export function libraryFolders(entries: readonly LibraryEntry[]): string[] {
  const seen = new Map<string, string>();
  for (const e of entries) {
    const id = e.folder.toLocaleLowerCase('en-GB');
    if (!seen.has(id)) seen.set(id, e.folder);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'en-GB'));
}

/**
 * Runs `task` over every item with at most `limit` running at once, like a small worker
 * pool. Each task handles its own errors; the returned promise settles when all are done.
 */
export async function forEachWithLimit<T>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next] as T;
      next += 1;
      await task(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** Fisher-Yates shuffle with an injectable random source, so tests can be deterministic. */
export function shuffled<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
