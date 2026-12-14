import { useState } from 'react';
import {
  describeLibraryEntry,
  MEDIA_TYPES,
  mediaUrl,
  splitSongName,
  type LibraryEntry,
  type MediaKind,
} from '@xmas-quiz/shared';
import { ApiRequestError } from '../../api/client.ts';
import { blankQuestion, type DraftQuestion } from '../../host/draft.ts';
import { libraryFolders, searchEntries, shuffled, suggestEntries } from '../../host/library.ts';
import { useServices } from '../../services.tsx';

const ACCEPT: Record<MediaKind, string> = {
  image: Object.keys(MEDIA_TYPES.image).join(','),
  audio: Object.keys(MEDIA_TYPES.audio).join(','),
};
const NOUN: Record<MediaKind, string> = { image: 'picture', audio: 'clip' };

/**
 * A question's picture or clip: upload a new file, or choose one from the media library.
 * The library panel pins the entries whose names match the question's answer at the top.
 */
export function MediaPicker({
  kind,
  label,
  title,
  mediaKey,
  onChange,
  library,
  answers,
}: {
  kind: MediaKind;
  /** Identifies the question, for accessible names: "Round 1 question 2". */
  label: string;
  title: string;
  mediaKey: string | null;
  onChange: (key: string | null) => void;
  library: readonly LibraryEntry[];
  /** The question's answers, for suggesting library entries. */
  answers: readonly string[];
}) {
  const { api, session } = useServices();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const name = `${label} ${NOUN[kind]}`;
  const chosen = mediaKey ? library.find((e) => e.key === mediaKey) : undefined;

  async function upload(file: File) {
    setError(null);
    setUploading(true);
    try {
      onChange(await api.uploadMedia(session.getHostKey() ?? '', file));
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : 'Could not upload that file.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="field">
      <span className="field__label">{title}</span>
      {mediaKey ? (
        <div className="media-preview">
          {kind === 'image' ? (
            <img className="question-media" src={mediaUrl(mediaKey)} alt={name} />
          ) : (
            <audio controls src={mediaUrl(mediaKey)} aria-label={name} />
          )}
          {chosen ? (
            <span className="small">From the library: {describeLibraryEntry(chosen)}</span>
          ) : null}
          <button type="button" className="link-button" onClick={() => onChange(null)}>
            Remove {NOUN[kind]}
          </button>
        </div>
      ) : (
        <div className="actions actions--inline">
          <input
            type="file"
            accept={ACCEPT[kind]}
            aria-label={name}
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <button
            type="button"
            className="link-button"
            aria-expanded={browsing}
            onClick={() => setBrowsing((b) => !b)}
          >
            {browsing ? 'Close library' : 'Choose from library'}
          </button>
        </div>
      )}
      {browsing && !mediaKey ? (
        <LibraryPanel
          kind={kind}
          label={name}
          library={library}
          answers={answers}
          onChoose={(entry) => {
            onChange(entry.key);
            setBrowsing(false);
          }}
        />
      ) : null}
      {uploading ? <p className="small">Uploading…</p> : null}
      {error ? (
        <p className="small field__error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function LibraryPanel({
  kind,
  label,
  library,
  answers,
  onChoose,
}: {
  kind: MediaKind;
  label: string;
  library: readonly LibraryEntry[];
  answers: readonly string[];
  onChoose: (entry: LibraryEntry) => void;
}) {
  const [search, setSearch] = useState('');
  const suggested = suggestEntries(library, kind, answers);
  const others = searchEntries(library, kind, search).filter((e) => !suggested.includes(e));

  const option = (entry: LibraryEntry, isSuggestion: boolean) => (
    <li key={`${entry.folder}/${entry.name}`}>
      <button type="button" className="library-option" onClick={() => onChoose(entry)}>
        {kind === 'image' ? (
          <img className="library-thumb" src={mediaUrl(entry.key)} alt="" loading="lazy" />
        ) : (
          <span aria-hidden="true">🎵</span>
        )}
        <span>
          {isSuggestion ? '⭐ ' : ''}
          {entry.folder} / {describeLibraryEntry(entry)}
        </span>
      </button>
    </li>
  );

  return (
    <div className="library-panel" role="region" aria-label={`${label} library`}>
      <input
        className="field__input"
        type="search"
        placeholder="Search the library"
        aria-label={`Search the library for ${label}`}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {suggested.length > 0 ? (
        <>
          <p className="small">Matches the answer:</p>
          <ul className="library-options">{suggested.map((e) => option(e, true))}</ul>
        </>
      ) : null}
      <ul className="library-options">{others.map((e) => option(e, false))}</ul>
      {suggested.length + others.length === 0 ? (
        <p className="small">
          Nothing in the library matches. Upload files on the Media library page.
        </p>
      ) : null}
    </div>
  );
}

/**
 * Builds one question per library entry in a folder. Pictures become free-text or
 * multiple-choice questions answered by the entry's name; clips become song questions with
 * title and artist taken from "Title - Artist". Everything stays editable before saving.
 */
export function questionsFromFolder(
  entries: readonly LibraryEntry[],
  options: { imageKind: 'freeText' | 'multipleChoice'; imagePrompt: string },
  random: () => number = Math.random,
): DraftQuestion[] {
  const images = entries.filter((e) => e.kind === 'image');
  return [...entries]
    .sort((a, b) => a.name.localeCompare(b.name, 'en-GB'))
    .map((entry): DraftQuestion => {
      if (entry.kind === 'audio') {
        const { title, artist } = splitSongName(entry.name);
        return {
          ...blankQuestion(),
          kind: 'song',
          prompt: 'Name that tune!',
          audioKey: entry.key,
          acceptedTitles: title,
          acceptedArtists: artist ?? '',
        };
      }
      if (options.imageKind === 'freeText') {
        return {
          ...blankQuestion(),
          kind: 'freeText',
          prompt: options.imagePrompt,
          imageKey: entry.key,
          acceptedAnswers: entry.name,
        };
      }
      // Wrong answers: up to three other names from the same folder, in a random order.
      const wrong = shuffled(
        images.filter((e) => e !== entry).map((e) => e.name),
        random,
      ).slice(0, 3);
      const choices = shuffled([entry.name, ...wrong], random);
      return {
        ...blankQuestion(),
        kind: 'multipleChoice',
        prompt: options.imagePrompt,
        imageKey: entry.key,
        choices,
        correctIndex: choices.indexOf(entry.name),
      };
    });
}

/** "Add questions from a folder": the form under each round. */
export function FolderImport({
  label,
  library,
  onAdd,
}: {
  /** "Round 1", for accessible names. */
  label: string;
  library: readonly LibraryEntry[];
  onAdd: (questions: DraftQuestion[]) => void;
}) {
  const folders = libraryFolders(library);
  const [open, setOpen] = useState(false);
  const [folder, setFolder] = useState('');
  const [imageKind, setImageKind] = useState<'freeText' | 'multipleChoice'>('freeText');
  const [imagePrompt, setImagePrompt] = useState('Which film is this?');

  if (folders.length === 0) return null;
  const chosen = folder || (folders[0] ?? '');
  const inFolder = library.filter(
    (e) => e.folder.toLocaleLowerCase('en-GB') === chosen.toLocaleLowerCase('en-GB'),
  );
  const hasImages = inFolder.some((e) => e.kind === 'image');

  if (!open) {
    return (
      <button type="button" className="link-button" onClick={() => setOpen(true)}>
        Add questions from a folder
      </button>
    );
  }

  return (
    <fieldset className="folder-import" aria-label={`${label}: add questions from a folder`}>
      <legend>Add questions from a folder</legend>
      <label className="field">
        <span className="field__label">Library folder</span>
        <select className="field__input" value={chosen} onChange={(e) => setFolder(e.target.value)}>
          {folders.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
      </label>
      {hasImages ? (
        <>
          <label className="field">
            <span className="field__label">Picture questions are</span>
            <select
              className="field__input"
              value={imageKind}
              onChange={(e) =>
                setImageKind(e.target.value === 'multipleChoice' ? 'multipleChoice' : 'freeText')
              }
            >
              <option value="freeText">Type the answer</option>
              <option value="multipleChoice">Multiple choice (other names as wrong answers)</option>
            </select>
          </label>
          <label className="field">
            <span className="field__label">Question for each picture</span>
            <input
              className="field__input"
              value={imagePrompt}
              onChange={(e) => setImagePrompt(e.target.value)}
            />
          </label>
        </>
      ) : null}
      <div className="actions actions--inline">
        <button
          type="button"
          className="button"
          onClick={() => {
            onAdd(questionsFromFolder(inFolder, { imageKind, imagePrompt }));
            setOpen(false);
          }}
        >
          Add {inFolder.length} {inFolder.length === 1 ? 'question' : 'questions'}
        </button>
        <button type="button" className="link-button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </fieldset>
  );
}
