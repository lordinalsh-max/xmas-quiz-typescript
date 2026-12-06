import { Link } from 'react-router';
import { Page } from '../components/common.tsx';

export function HomePage() {
  return (
    <Page title="🎄 Christmas Quiz">
      <p className="lead">Grab your phone and get ready!</p>
      <nav className="actions" aria-label="Start">
        <Link className="button button--primary" to="/join">
          Join a game
        </Link>
        <Link className="button" to="/host">
          Host a quiz
        </Link>
      </nav>
    </Page>
  );
}
