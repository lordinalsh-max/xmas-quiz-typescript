import { describe, expect, it } from '@jest/globals';
import { screen } from '@testing-library/react';
import { renderApp } from './harness.tsx';

describe('app shell', () => {
  it('renders the home page with both entry points', () => {
    renderApp('/');
    expect(screen.getByRole('heading', { level: 1, name: /christmas quiz/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Join a game' })).toHaveAttribute('href', '/join');
    expect(screen.getByRole('link', { name: 'Host a quiz' })).toHaveAttribute('href', '/host');
  });

  it('shows a friendly page for unknown routes', () => {
    renderApp('/nope');
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});
