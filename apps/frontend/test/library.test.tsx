import { describe, expect, it, jest } from '@jest/globals';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LibraryEntry } from '@xmas-quiz/shared';
import { ApiRequestError } from '../src/api/client.ts';
import { renderApp } from './harness.tsx';

const existing: LibraryEntry[] = [
  { folder: 'Films', name: 'Elf', kind: 'image', key: 'media/elf.gif', uploadedAt: 1 },
  {
    folder: 'Songs',
    name: 'Last Christmas - Wham!',
    kind: 'audio',
    key: 'media/lc.mp3',
    uploadedAt: 1,
  },
];

const gif = (name: string) => new File(['GIF89a'], name, { type: 'image/gif' });

describe('Media library page', () => {
  it('sends you to unlock host mode first', () => {
    renderApp('/host/library');
    expect(screen.getByRole('heading', { name: /host/i })).toBeInTheDocument();
  });

  it('shows the library by folder, songs as "Title by Artist"', async () => {
    renderApp('/host/library', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.listLibrary.mockResolvedValue(existing);
    });
    const films = await screen.findByRole('region', { name: 'Folder Films' });
    expect(within(films).getByRole('img', { name: 'Elf' })).toHaveAttribute(
      'src',
      '/media/elf.gif',
    );
    const songs = screen.getByRole('region', { name: 'Folder Songs' });
    expect(within(songs).getByText('Last Christmas by Wham!')).toBeInTheDocument();
  });

  it('bulk uploads into a folder, names entries from file names, and retries failures', async () => {
    const user = userEvent.setup();
    let failOnce = true;
    const h = renderApp('/host/library', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.uploadMedia.mockImplementation((_key, file) => {
        if (file.name === 'Home Alone.gif' && failOnce) {
          failOnce = false;
          return Promise.reject(new ApiRequestError(0, 'NETWORK', 'Connection lost'));
        }
        return Promise.resolve(`media/${file.name.length}.gif`);
      });
      api.addLibraryEntry.mockImplementation((_key, entry) =>
        Promise.resolve({ ...entry, uploadedAt: 2 }),
      );
    });

    const filesInput = screen.getByLabelText('Choose files');
    expect(filesInput).toBeDisabled(); // a folder is needed first
    await user.type(screen.getByLabelText('Folder'), 'Films');
    await user.upload(filesInput, [gif('Elf.gif'), gif('Home Alone.gif'), gif('The Grinch.gif')]);

    const uploads = screen.getByRole('region', { name: 'Uploads' });
    await waitFor(() => {
      expect(within(uploads).getAllByText('✅ Added')).toHaveLength(2);
    });
    expect(within(uploads).getByText(/Failed: Connection lost/)).toBeInTheDocument();
    expect(h.api.addLibraryEntry).toHaveBeenCalledWith('mince-pies', {
      folder: 'Films',
      name: 'The Grinch',
      kind: 'image',
      key: 'media/14.gif',
    });

    await user.click(screen.getByRole('button', { name: 'Retry failed (1)' }));
    await waitFor(() => {
      expect(within(uploads).getAllByText('✅ Added')).toHaveLength(3);
    });
    const films = screen.getByRole('region', { name: 'Folder Films' });
    expect(within(films).getAllByRole('img')).toHaveLength(3);
  });

  it('removes an entry after confirming', async () => {
    const user = userEvent.setup();
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    const h = renderApp('/host/library', ({ session, api }) => {
      session.setHostKey('mince-pies');
      api.listLibrary.mockResolvedValue(existing);
      api.deleteLibraryEntry.mockResolvedValue(undefined);
    });
    const films = await screen.findByRole('region', { name: 'Folder Films' });
    await user.click(within(films).getByRole('button', { name: 'Remove' }));
    expect(h.api.deleteLibraryEntry).toHaveBeenCalledWith(
      'mince-pies',
      expect.objectContaining({ folder: 'Films', name: 'Elf' }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Folder Films' })).not.toBeInTheDocument();
    });
    confirm.mockRestore();
  });
});
