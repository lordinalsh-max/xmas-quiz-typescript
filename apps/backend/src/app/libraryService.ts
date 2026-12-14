import { z } from 'zod';
import {
  AddLibraryEntryRequestSchema,
  normaliseFreeText,
  type LibraryEntry,
} from '@xmas-quiz/shared';
import { err, ok, type Result } from '../domain/result.ts';
import type { AppDeps } from './deps.ts';
import type { ValidationFailure } from './quizService.ts';

/**
 * Entries are identified by normalised folder and name, so "Films/Home Alone" and
 * "films/home alone!" are the same entry. A name that normalises to nothing ("!!!") is refused:
 * it could never be matched to an answer anyway.
 */
function entryKeys(folder: string, name: string): { folderKey: string; nameKey: string } | null {
  const folderKey = normaliseFreeText(folder);
  const nameKey = normaliseFreeText(name);
  return folderKey === '' || nameKey === '' ? null : { folderKey, nameKey };
}

const invalid = (message: string) => err<ValidationFailure>({ code: 'VALIDATION', message });

export class LibraryService {
  constructor(private readonly deps: Pick<AppDeps, 'library' | 'clock'>) {}

  list(): Promise<LibraryEntry[]> {
    return this.deps.library.list();
  }

  async add(body: unknown): Promise<Result<LibraryEntry, ValidationFailure>> {
    const parsed = AddLibraryEntryRequestSchema.safeParse(body);
    if (!parsed.success) return invalid(z.prettifyError(parsed.error));
    const ids = entryKeys(parsed.data.folder, parsed.data.name);
    if (!ids) return invalid('Folder and name need at least one letter or number');
    const entry: LibraryEntry = { ...parsed.data, uploadedAt: this.deps.clock.now() };
    await this.deps.library.put(ids.folderKey, ids.nameKey, entry);
    return ok(entry);
  }

  async remove(folder: string, name: string): Promise<Result<null, ValidationFailure>> {
    const ids = entryKeys(folder, name);
    if (!ids) return invalid('No such entry');
    await this.deps.library.delete(ids.folderKey, ids.nameKey);
    return ok(null);
  }
}
