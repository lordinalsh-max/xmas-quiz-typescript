/** Phase 1 placeholder: proves the toolchain end to end. Real screens arrive in Phase 5. */
export function App() {
  return (
    <main className="page">
      <h1>🎄 Christmas Quiz</h1>
      <p className="lead">Grab your phone and get ready!</p>
      <nav className="actions" aria-label="Start">
        <a className="button button--primary" href="/join">
          Join a game
        </a>
        <a className="button" href="/host">
          Host a quiz
        </a>
      </nav>
    </main>
  );
}
