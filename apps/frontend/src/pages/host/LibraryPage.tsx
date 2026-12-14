import { useState, type DragEvent } from 'react';
import { Link, Navigate } from 'react-router';
import {
  describeLibraryEntry,
  isMediaContentType,
  LIBRARY_LIMITS,
  libraryNameFromFile,
  MEDIA_CONTENT_TYPES,
  mediaKindOf,
  mediaUrl,
  type LibraryEntry,
} from '@xmas-quiz/shared';
import { ApiRequestError } from '../../api/client.ts';
import { ErrorBanner, Page } from '../../components/common.tsx';
import { forEachWithLimit, libraryFolders } from '../../host/library.ts';
import { useLibrary } from '../../host/useLibrary.ts';
import { useServices } from '../../services.tsx';

type UploadStatus = 'queued' | 'uploading' | 'done' | 'failed';

interface QueuedUpload {
  readonly id: number;
  readonly file: File;
  readonly folder: string;
  readonly name: string;
  status: UploadStatus;
  /** Why the last attempt failed; cleared when it is retried. */
  error: string | null;
}

const STATUS_TEXT: Record<UploadStatus, string> = {
  queued: 'Waiting',
  uploading: 'Uploading…',
  done: '✅ Added',
  failed: '❌ Failed',
};

/**
 * Choosing a whole folder gives each file a path like "Films/Home Alone.gif": use the folder
 * name from the path, and fall back to the folder typed on the page.
 */
function folderFor(file: File, typed: string): string {
  const parts = file.webkitRelativePath.split('/');
  return parts.length > 1 && parts[0] ? parts[0] : typed.trim();
}

let nextId = 1;

/**
 * Bulk upload into the media library. Files are named after their answers ("Home Alone.gif",
 * "Last Christmas - Wham!.mp3"); the name is kept in the library index and the file is stored
 * under a random key, so players never see the answer in a URL (ADR 0015).
 */
export function LibraryPage() {
  const { api, session } = useServices();
  const hostKey = session.getHostKey();
  const library = useLibrary();
  const [folder, setFolder] = useState('');
  const [queue, setQueue] = useState<QueuedUpload[]>([]);
  const [dragging, setDragging] = useState(false);

  if (!hostKey) return <Navigate to="/host" replace />;

  const setStatus = (id: number, status: UploadStatus, error?: string) =>
    setQueue((q) => q.map((u) => (u.id === id ? { ...u, status, error: error ?? null } : u)));

  async function uploadOne(item: QueuedUpload): Promise<void> {
    setStatus(item.id, 'uploading');
    try {
      const key = await api.uploadMedia(hostKey ?? '', item.file);
      // uploadMedia has already rejected anything that isn't an accepted media type.
      const kind = isMediaContentType(item.file.type) ? mediaKindOf(item.file.type) : 'image';
      const entry = await api.addLibraryEntry(hostKey ?? '', {
        folder: item.folder,
        name: item.name,
        kind,
        key,
      });
      library.upsert(entry);
      setStatus(item.id, 'done');
    } catch (e) {
      setStatus(item.id, 'failed', e instanceof ApiRequestError ? e.message : 'Upload failed');
    }
  }

  function start(items: QueuedUpload[]) {
    void forEachWithLimit(items, LIBRARY_LIMITS.uploadConcurrency, uploadOne);
  }

  function addFiles(files: readonly File[]) {
    const items = files.map((file): QueuedUpload => ({
      id: nextId++,
      file,
      folder: folderFor(file, folder),
      name: libraryNameFromFile(file.name),
      status: 'queued',
      error: null,
    }));
    // A chosen folder often holds stray files (Thumbs.db, .DS_Store): skip anything that
    // isn't media when it came from a folder; a file picked by hand still reports its error.
    const usable = items.filter(
      (i) =>
        i.folder !== '' && (i.file.webkitRelativePath === '' || isMediaContentType(i.file.type)),
    );
    setQueue((q) => [...q, ...usable]);
    start(usable);
  }

  function retryFailed() {
    const failed = queue.filter((u) => u.status === 'failed');
    setQueue((q) =>
      q.map((u) => (u.status === 'failed' ? { ...u, status: 'queued', error: null } : u)),
    );
    start(failed);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (folder.trim() !== '') addFiles([...event.dataTransfer.files]);
  }

  const folders = libraryFolders(library.entries);
  const failedCount = queue.filter((u) => u.status === 'failed').length;
  const accept = MEDIA_CONTENT_TYPES.join(',');

  return (
    <Page title="Media library">
      <div className="actions actions--inline">
        <Link to="/host" className="link-button">
          Back to quizzes
        </Link>
      </div>
      <p className="lead">
        Name each file after its answer: <code>Home Alone.gif</code>, or for songs{' '}
        <code>Last Christmas - Wham!.mp3</code> (title, then &ldquo; - &rdquo;, then artist).
        Players never see these names.
      </p>

      <label className="field">
        <span className="field__label">Folder</span>
        <input
          className="field__input"
          list="library-folders"
          value={folder}
          maxLength={LIBRARY_LIMITS.folderMax}
          placeholder="e.g. Films or Songs"
          onChange={(e) => setFolder(e.target.value)}
        />
        <datalist id="library-folders">
          {folders.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
      </label>

      <div
        className={`drop-zone${dragging ? ' drop-zone--active' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <p>{folder.trim() === '' ? 'Choose a folder first, then' : 'Drop files here, or'}</p>
        <label className="field">
          <span className="field__label">Choose files</span>
          <input
            type="file"
            multiple
            accept={accept}
            disabled={folder.trim() === ''}
            onChange={(e) => {
              addFiles([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </label>
        <label className="field">
          <span className="field__label">Or a whole folder (its name becomes the folder)</span>
          <input
            type="file"
            multiple
            // Not in React's types: lets the browser pick a directory and keep relative paths.
            {...{ webkitdirectory: '' }}
            onChange={(e) => {
              addFiles([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {queue.length > 0 ? (
        <section aria-label="Uploads">
          <h2>Uploads</h2>
          <ul className="upload-queue">
            {queue.map((u) => (
              <li key={u.id}>
                <span>
                  {u.folder} / {u.name}
                </span>{' '}
                <span className={`upload-status upload-status--${u.status}`}>
                  {STATUS_TEXT[u.status]}
                  {u.error ? `: ${u.error}` : ''}
                </span>
              </li>
            ))}
          </ul>
          {failedCount > 0 ? (
            <button type="button" className="button" onClick={retryFailed}>
              Retry failed ({failedCount})
            </button>
          ) : null}
        </section>
      ) : null}

      {library.error ? <ErrorBanner message={library.error} /> : null}
      {library.loading ? <p>Loading the library…</p> : null}
      {folders.map((f) => (
        <section key={f} aria-label={`Folder ${f}`} className="library-folder">
          <h2>{f}</h2>
          <ul className="library-grid">
            {library.entries
              .filter((e) => e.folder.toLocaleLowerCase('en-GB') === f.toLocaleLowerCase('en-GB'))
              .sort((a, b) => a.name.localeCompare(b.name, 'en-GB'))
              .map((e) => (
                <LibraryItem key={`${e.folder}/${e.name}`} entry={e} onDelete={library.remove} />
              ))}
          </ul>
        </section>
      ))}
      {!library.loading && library.entries.length === 0 ? (
        <p>The library is empty. Upload some GIFs or song clips to get started.</p>
      ) : null}
    </Page>
  );
}

function LibraryItem({
  entry,
  onDelete,
}: {
  entry: LibraryEntry;
  onDelete: (entry: LibraryEntry) => Promise<void>;
}) {
  const label = describeLibraryEntry(entry);
  return (
    <li className="library-item">
      {entry.kind === 'image' ? (
        <img className="library-thumb" src={mediaUrl(entry.key)} alt={label} loading="lazy" />
      ) : (
        <audio controls preload="none" src={mediaUrl(entry.key)} aria-label={label} />
      )}
      <span>{label}</span>
      <button
        type="button"
        className="link-button"
        onClick={() => {
          if (window.confirm(`Remove "${label}" from the library? Quizzes using it keep it.`)) {
            void onDelete(entry);
          }
        }}
      >
        Remove
      </button>
    </li>
  );
}
