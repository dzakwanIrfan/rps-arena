import { useState } from 'react';
import { MOVES } from '@rps-arena/shared/types';
import { devPasswordLogin, discordLogin, guestLogin, startLogin, type AuthState } from '../ags/auth';
import { discordAvailable } from '../ags/discord';
import { Logo, MoveIcon, PlatformIcon } from '../components/pixel-art/icons';
import { Field } from '../components/ui/Field';
import { Notice } from '../components/ui/Notice';
import { PixelButton } from '../components/ui/PixelButton';

type Method = 'accelbyte' | 'discord' | 'guest' | 'dev';

// What the clicked button says while its sign-in runs, so the player sees which path is working.
const BUSY_LABEL: Record<Method, string> = {
  accelbyte: 'Opening AccelByte…',
  discord: 'Waiting for Discord…',
  guest: 'Starting as guest…',
  dev: 'Signing in…',
};

// The signed-out screen, also shown while /callback exchanges the code. One job: get the player in, with as few words
// as that takes. The AccelByte sign-in is the focal point and sits above the fold on a 320x568 phone (UX-02); Discord
// and guest are the alternatives (ADR 008). Only the guest option says something extra, because its progress lives in
// this browser alone; the Account screen explains the rest.
export function TitleScreen({ auth }: { auth: Exclude<AuthState, { kind: 'signed-in' }> }) {
  const [method, setMethod] = useState<Method | null>(null);
  const signingIn = auth.kind === 'signing-in';
  const label = (m: Method, idle: string) => (signingIn && method === m ? BUSY_LABEL[m] : idle);
  const start = (m: Method, signIn: () => Promise<void>) => {
    setMethod(m);
    void signIn();
  };

  return (
    <main className="title">
      <div className="title__card px-card px-frame px-card--raised">
        <header className="title__hero">
          <h1 className="title__logo">
            <Logo variant="title" scale={3} />
            <span className="sr-only">RPS Arena</span>
          </h1>
          <p className="title__tagline">One round. One rival. The server referees.</p>
          {/* The three choices of every match: the game itself, not decoration. */}
          <div className="title__moves" aria-hidden="true">
            {MOVES.map((move) => (
              <MoveIcon key={move} move={move} scale={3} />
            ))}
          </div>
        </header>

        <section className="title__signin" aria-label="Sign in">
          {auth.kind === 'error' ? (
            <Notice tone="error">{auth.message}</Notice>
          ) : (
            // "Signed out" is the idle state: announced and read by the E2E scripts, but not worth a visible line.
            <p className={signingIn ? 'title__status status-line' : 'sr-only'} role="status">
              {signingIn ? (method === 'discord' ? 'Finish signing in in the Discord window.' : 'Signing in…') : 'Signed out'}
            </p>
          )}

          <PixelButton variant="primary" size="lg" disabled={signingIn} onClick={() => start('accelbyte', startLogin)}>
            {label('accelbyte', 'Sign in with AccelByte')}
          </PixelButton>

          <p className="title__or">or</p>

          {discordAvailable ? (
            <PixelButton icon={<PlatformIcon platformId="discord" />} disabled={signingIn} onClick={() => start('discord', discordLogin)}>
              {label('discord', 'Sign in with Discord')}
            </PixelButton>
          ) : null}

          {/* The caption sits tight under its own button and names it, so it cannot read as a note on the others. */}
          <div className="title__guest">
            <PixelButton
              icon={<PlatformIcon platformId="device" />}
              disabled={signingIn}
              aria-describedby="guest-hint"
              onClick={() => start('guest', guestLogin)}
            >
              {label('guest', 'Play as guest')}
            </PixelButton>
            <p id="guest-hint" className="title__hint">
              Guest progress stays in this browser. Reloading signs you out.
            </p>
          </div>

          {/* <p className="title__footnote">Reloading signs you out.</p> */}
        </section>

        {import.meta.env.DEV ? <DevSignIn disabled={signingIn} busy={signingIn && method === 'dev'} onStart={() => setMethod('dev')} /> : null}
      </div>
    </main>
  );
}

// Cut-line (Phase 1, ADR 001): the password grant for test accounts, compiled into dev builds only.
function DevSignIn({ disabled, busy, onStart }: { disabled: boolean; busy: boolean; onStart: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  return (
    // Folded away: players never see it, and a developer opens it in one click (scripts: openDevSignIn).
    <details className="title__dev">
      <summary className="title__dev-title">Test account (dev only)</summary>
      <form
        className="title__dev-form"
        aria-label="Test account"
        onSubmit={(event) => {
          event.preventDefault();
          onStart();
          void devPasswordLogin(username, password);
        }}
      >
        <Field id="dev-username" label="Email or username">
          <input autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} />
        </Field>
        <Field id="dev-password" label="Password">
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <div>
          <PixelButton type="submit" disabled={disabled}>
            {busy ? BUSY_LABEL.dev : 'Sign in (dev only)'}
          </PixelButton>
        </div>
      </form>
    </details>
  );
}
