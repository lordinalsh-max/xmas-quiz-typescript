import { useCallback, useEffect, useState } from 'react';
import { normaliseFreeText, type LibraryEntry } from '@xmas-quiz/shared';
import { ApiRequestError } from '../api/client.ts';
import { useServices } from '../services.tsx';

const sameEntry = (a: LibraryEntry, b: Pick<LibraryEntry, 'folder' | 'name'>) =>
  normaliseFreeText(a.folder) === normaliseFreeText(b.folder) &&
  normaliseFreeText(a.name) === normaliseFreeText(b.name);

/** The media library, loaded once per page, with local updates after uploads and deletes. */
export function useLibrary() {
  const { api, session } = useServices();
  const hostKey = session.getHostKey() ?? '';
  const [entries, setEntries] = useState<LibraryEntry[]>([]);
  // Without a passphrase the page redirects, so there is nothing to load.
  const [loading, setLoading] = useState(hostKey !== '');
  const [error, setError] = useState<string | null>(null);

  // Same pattern as the quiz list: state is only set when the request settles, and a
  // `cancelled` flag ignores a reply that arrives after the page has gone.
  useEffect(() => {
    if (hostKey === '') return;
    let cancelled = false;
    api.listLibrary(hostKey).then(
      (list) => {
        if (cancelled) return;
        setEntries(list);
        setLoading(false);
      },
      (e: unknown) => {
        if (cancelled) return;
        setError(e instanceof ApiRequestError ? e.message : 'Could not load the media library.');
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [api, hostKey]);

  /** Adds an entry, or replaces the one with the same folder and name (as the server does). */
  const upsert = useCallback((entry: LibraryEntry) => {
    setEntries((list) => [...list.filter((e) => !sameEntry(e, entry)), entry]);
  }, []);

  const remove = useCallback(
    async (entry: LibraryEntry) => {
      await api.deleteLibraryEntry(hostKey, entry);
      setEntries((list) => list.filter((e) => !sameEntry(e, entry)));
    },
    [api, hostKey],
  );

  return { entries, loading, error, upsert, remove };
}
