import { useLobby } from '../useLobby';

export function LogPanel() {
  const { log } = useLobby();
  return (
    <section className="panel span-all" aria-labelledby="log-title">
      <h2 id="log-title">Lobby log</h2>
      {log.length === 0 ? (
        <p className="status-line">No Lobby frames yet. Signing in opens the connection.</p>
      ) : (
        <>
          <p className="status-line">Newest first, up to 100 frames. Token fields are redacted.</p>
          {/* Focusable so keyboard users can scroll the list. */}
          <ol className="log" tabIndex={0} aria-label="Lobby frames">
            {log.map((entry) => (
              <li key={entry.seq}>
                <span>{new Date(entry.at).toLocaleTimeString([], { hour12: false })}</span>
                <span>{entry.direction}</span>
                <span className="log-type">{entry.type}</span>
                <span className="log-summary">{entry.summary}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
