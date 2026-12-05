import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import { App } from './App.tsx';

// RTL queries by role/name — what a user (or screen reader) perceives — not by CSS class.
describe('App', () => {
  it('shows the title and both entry points', () => {
    render(<App />);

    expect(screen.getByRole('heading', { level: 1, name: /christmas quiz/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Join a game' })).toHaveAttribute('href', '/join');
    expect(screen.getByRole('link', { name: 'Host a quiz' })).toHaveAttribute('href', '/host');
  });
});
