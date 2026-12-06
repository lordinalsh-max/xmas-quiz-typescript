import { useEffect, useState, type ReactNode } from 'react';
import type { Standing } from '@xmas-quiz/shared';
import type { ConnectionStatus } from '../live/connection.ts';
import { useServices } from '../services.tsx';
import { fractionLeft, secondsLeft } from '../state/countdown.ts';

export function Page({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <main className="page">
      {title ? <h1>{title}</h1> : null}
      {children}
    </main>
  );
}

/** Shown whenever the live connection isn't up, so nobody wonders why nothing happens. */
export function ConnectionBanner({ status }: { status: ConnectionStatus }) {
  if (status === 'open') return null;
  const text =
    status === 'connecting'
      ? 'Connecting…'
      : status === 'reconnecting'
        ? 'Reconnecting… hang on'
        : 'Disconnected';
  return (
    <p className="banner banner--warning" role="status">
      {text}
    </p>
  );
}

export function ErrorBanner({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  return (
    <div className="banner banner--error" role="alert">
      <span>{message}</span>
      {onDismiss ? (
        <button type="button" className="link-button" onClick={onDismiss}>
          OK
        </button>
      ) : null}
    </div>
  );
}

/** Re-renders a few times a second while mounted; the clock comes from services for tests. */
function useNow(intervalMs = 250): number {
  const { now } = useServices();
  const [time, setTime] = useState(now);
  useEffect(() => {
    const id = setInterval(() => setTime(now()), intervalMs);
    return () => clearInterval(id);
  }, [now, intervalMs]);
  return time;
}

export function Countdown({
  deadline,
  timeLimitSeconds,
  clockOffsetMs,
}: {
  deadline: number;
  timeLimitSeconds: number;
  clockOffsetMs: number;
}) {
  const now = useNow();
  const seconds = secondsLeft(deadline, now, clockOffsetMs);
  const fraction = fractionLeft(deadline, timeLimitSeconds, now, clockOffsetMs);
  return (
    <div className="countdown" aria-label={`${seconds} seconds left`}>
      <span className="countdown__number" aria-hidden="true">
        {seconds}
      </span>
      <span className="countdown__bar" aria-hidden="true">
        <span className="countdown__fill" style={{ width: `${(fraction * 100).toFixed(1)}%` }} />
      </span>
    </div>
  );
}

const medal = (rank: number) =>
  rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `${rank}.`;

export function StandingsList({
  standings,
  highlight,
}: {
  standings: readonly Standing[];
  highlight?: string;
}) {
  return (
    <ol className="standings">
      {standings.map((s) => (
        <li
          key={s.playerId}
          className={
            s.playerId === highlight ? 'standings__row standings__row--me' : 'standings__row'
          }
        >
          <span className="standings__rank">{medal(s.rank)}</span>
          <span className="standings__name">{s.name}</span>
          <span className="standings__score">{s.score.toLocaleString('en-GB')}</span>
        </li>
      ))}
    </ol>
  );
}
