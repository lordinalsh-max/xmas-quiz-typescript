import { describe, expect, it } from 'vitest';
import {
  AddLibraryEntryRequestSchema,
  describeLibraryEntry,
  libraryNameFromFile,
  splitSongName,
} from '../src/library.ts';

describe('libraryNameFromFile', () => {
  it.each([
    ['Home Alone.gif', 'Home Alone'],
    ['  The   Grinch .webp', 'The Grinch'],
    ['Last Christmas - Wham!.mp3', 'Last Christmas - Wham!'],
    ['Dr. Seuss.png', 'Dr. Seuss'], // only the last extension goes
    ['no-extension', 'no-extension'],
  ])('%j → %j', (file, name) => {
    expect(libraryNameFromFile(file)).toBe(name);
  });
});

describe('splitSongName', () => {
  it.each([
    ['Last Christmas - Wham!', 'Last Christmas', 'Wham!'],
    // Split on the LAST separator, so a title containing " - " survives.
    ['Merry Xmas - Everybody - Slade', 'Merry Xmas - Everybody', 'Slade'],
    ['Last Christmas', 'Last Christmas', null],
    ['Last Christmas - ', 'Last Christmas -', null],
    [' - Wham!', '- Wham!', null],
    ['Jingle Bell Rock-Bobby Helms', 'Jingle Bell Rock-Bobby Helms', null], // needs spaces
  ])('%j → title %j, artist %j', (name, title, artist) => {
    expect(splitSongName(name)).toEqual({ title, artist });
  });
});

describe('describeLibraryEntry', () => {
  it('shows pictures by name and songs as "Title by Artist"', () => {
    expect(describeLibraryEntry({ kind: 'image', name: 'Elf' })).toBe('Elf');
    expect(describeLibraryEntry({ kind: 'audio', name: 'Last Christmas - Wham!' })).toBe(
      'Last Christmas by Wham!',
    );
    expect(describeLibraryEntry({ kind: 'audio', name: 'Silent Night' })).toBe('Silent Night');
  });
});

describe('AddLibraryEntryRequestSchema', () => {
  const entry = (overrides: Record<string, unknown> = {}) => ({
    folder: 'Films',
    name: 'Home Alone',
    kind: 'image',
    key: 'media/abc.gif',
    ...overrides,
  });

  it('accepts and trims a valid entry', () => {
    expect(AddLibraryEntryRequestSchema.parse(entry({ folder: ' Films ' }))).toEqual(entry());
  });

  it.each([
    ['a clip key for an image', { key: 'media/abc.mp3' }],
    ['an image key for a clip', { kind: 'audio' }],
    ['a key outside media/', { key: 'https://example.com/a.gif' }],
    ['a slash in the folder', { folder: 'Films/Old' }],
    ['a slash in the name', { name: 'AC/DC' }],
    ['an empty name', { name: '  ' }],
    ['a long folder', { folder: 'x'.repeat(41) }],
    ['an unknown kind', { kind: 'video' }],
  ])('rejects %s', (_label, overrides) => {
    expect(AddLibraryEntryRequestSchema.safeParse(entry(overrides)).success).toBe(false);
  });
});
