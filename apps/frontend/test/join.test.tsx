import { describe, expect, it } from '@jest/globals';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiRequestError } from '../src/api/client.ts';
import { renderApp } from './harness.tsx';

describe('Join page', () => {
  it('pre-fills the code from a shared link', () => {
    renderApp('/join?code=ACDEF');
    expect(screen.getByLabelText('Game code')).toHaveValue('ACDEF');
  });

  it('validates on the phone before calling the server', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/join');
    await user.type(screen.getByLabelText('Game code'), '12');
    await user.click(screen.getByRole('button', { name: 'Join' }));

    expect(screen.getByText('That code does not look right')).toBeInTheDocument();
    expect(screen.getByText('Please enter your name')).toBeInTheDocument();
    expect(screen.getByLabelText('Game code')).toHaveAttribute('aria-invalid', 'true');
    expect(api.joinGame).not.toHaveBeenCalled();
  });

  it('joins, remembers the player and opens the game screen', async () => {
    const user = userEvent.setup();
    const h = renderApp('/join', ({ api }) => {
      api.joinGame.mockResolvedValue({
        gameId: 'g1',
        playerId: 'p1',
        playerToken: 't1',
        name: 'Nan',
      });
    });

    await user.type(screen.getByLabelText('Game code'), ' ac def ');
    await user.type(screen.getByLabelText('Your name'), 'Nan');
    await user.click(screen.getByRole('button', { name: 'Join' }));

    // The normalised values are what reach the server.
    expect(h.api.joinGame).toHaveBeenCalledWith({ joinCode: 'ACDEF', name: 'Nan' });
    expect(h.session.getPlayer()).toEqual({
      gameId: 'g1',
      playerId: 'p1',
      playerToken: 't1',
      name: 'Nan',
    });
    expect(await screen.findByText('Getting the game…')).toBeInTheDocument();
    expect(h.connection().query).toEqual({
      role: 'player',
      gameId: 'g1',
      playerId: 'p1',
      token: 't1',
    });
  });

  it("shows the server's explanation when joining fails", async () => {
    const user = userEvent.setup();
    renderApp('/join', ({ api }) => {
      api.joinGame.mockRejectedValue(
        new ApiRequestError(409, 'NAME_TAKEN', 'Someone is already using that name — try another.'),
      );
    });
    await user.type(screen.getByLabelText('Game code'), 'ACDEF');
    await user.type(screen.getByLabelText('Your name'), 'Nan');
    await user.click(screen.getByRole('button', { name: 'Join' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Someone is already using that name',
    );
    expect(screen.getByRole('button', { name: 'Join' })).toBeEnabled();
  });
});
