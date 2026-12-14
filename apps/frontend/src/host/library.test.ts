import { describe, expect, it } from '@jest/globals';
import type { LibraryEntry } from '@xmas-quiz/shared';
import {
  forEachWithLimit,
  libraryFolders,
  searchEntries,
  shuffled,
  suggestEntries,
} from './library.ts';

const entry = (
  folder: string,
  name: string,
  kind: LibraryEntry['kind'] = 'image',
): LibraryEntry => ({
  folder,
  name,
  kind,
  key: kind === 'image' ? `media/${name.length}.gif` : `media/${name.length}.mp3`,
  uploadedAt: 1,
});

const library = [
  entry('Films', 'Home Alone'),
  entry('Films', 'The Grinch'),
  entry('films', 'Elf'),
  entry('Songs', 'Last Christmas - Wham!', 'audio'),
  entry('Songs', 'Silent Night', 'audio'),
];

describe('suggestEntries', () => {
  it('matches answers with the marking rules (case, articles, one typo)', () => {
    expect(suggestEntries(library, 'image', ['home alon']).map((e) => e.name)).toEqual([
      'Home Alone',
    ]);
    expect(suggestEntries(library, 'image', ['Grinch']).map((e) => e.name)).toEqual(['The Grinch']);
  });

  it('matches a song by its title alone, and only clips for clips', () => {
    expect(suggestEntries(library, 'audio', ['last christmas']).map((e) => e.name)).toEqual([
      'Last Christmas - Wham!',
    ]);
    expect(suggestEntries(library, 'image', ['last christmas'])).toEqual([]);
  });

  it('suggests nothing without an answer', () => {
    expect(suggestEntries(library, 'image', ['', '  '])).toEqual([]);
  });
});

describe('searchEntries', () => {
  it('filters by kind and by folder or name text', () => {
    expect(searchEntries(library, 'image', '').length).toBe(3);
    expect(searchEntries(library, 'image', 'GRINCH').map((e) => e.name)).toEqual(['The Grinch']);
    expect(searchEntries(library, 'audio', 'songs').length).toBe(2);
  });
});

describe('libraryFolders', () => {
  it('lists each folder once, ignoring case, in order', () => {
    expect(libraryFolders(library)).toEqual(['Films', 'Songs']);
  });
});

describe('forEachWithLimit', () => {
  it('runs every task, never more than the limit at once', async () => {
    let running = 0;
    let peak = 0;
    const done: number[] = [];
    await forEachWithLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, n % 3));
      done.push(n);
      running -= 1;
    });
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(peak).toBe(3);
  });

  it('does nothing for an empty list', async () => {
    await expect(forEachWithLimit([], 3, () => Promise.reject(new Error('no')))).resolves.toBe(
      undefined,
    );
  });
});

describe('shuffled', () => {
  it('keeps every item and leaves the input alone', () => {
    const input = ['a', 'b', 'c', 'd'];
    const out = shuffled(input, () => 0);
    expect([...out].sort()).toEqual(input);
    expect(input).toEqual(['a', 'b', 'c', 'd']);
    expect(out).toEqual(['b', 'c', 'd', 'a']);
  });
});
