import { MOVES } from '@rps-arena/shared/types';

export function App() {
  return (
    <>
      <header>
        <h1>RPS Arena</h1>
        <p>One-on-one rock, paper, scissors, built on AccelByte Gaming Services.</p>
      </header>
      <main>
        <h2>Moves</h2>
        <p>This list comes from the @rps-arena/shared package.</p>
        <ul>
          {MOVES.map((move) => (
            <li key={move}>{move}</li>
          ))}
        </ul>
      </main>
      <footer>
        <p>Phase 0 skeleton: no AGS calls yet. Sign-in comes in Phase 1.</p>
      </footer>
    </>
  );
}
