import { useState } from 'react';
import { devPasswordLogin, guestLogin, startLogin, type AuthState } from '../ags/auth';
import { Logo } from '../components/pixel-art/icons';
import { Field } from '../components/ui/Field';
import { PixelButton } from '../components/ui/PixelButton';

// The signed-out screen, also shown while /callback exchanges the code. One job: sign in. The primary action is the
// focal point and sits above the fold on a 320x568 phone (UX-02); every state line says the same thing (UX-06).
export function TitleScreen({ auth }: { auth: Exclude<AuthState, { kind: 'signed-in' }> }) {
  const [redirecting, setRedirecting] = useState(false);
  const signingIn = auth.kind === 'signing-in' || redirecting;
  const status = auth.kind === 'signing-in' ? 'Signing in…' : auth.kind === 'error' ? auth.message : 'Signed out';

  return (
    <main className="title">
      <div className="title__card px-card px-frame px-card--raised">
        <h1 className="title__logo">
          <Logo variant="title" scale={3} />
          <span className="sr-only">RPS Arena</span>
        </h1>
        <p className="title__tagline">One round of rock, paper, scissors against another player. The server referees.</p>
        <p className={auth.kind === 'error' ? 'error' : 'status-line'} role={auth.kind === 'error' ? 'alert' : 'status'}>
          {status}
        </p>
        <div className="title__actions">
          <PixelButton
            variant="primary"
            size="lg"
            disabled={signingIn}
            onClick={() => {
              setRedirecting(true);
              void startLogin();
            }}
          >
            Sign in with AccelByte
          </PixelButton>
          {/* UX-03: this path takes the person's own AccelByte account; test accounts use the form below. */}
          <p className="title__hint">Uses your AccelByte account. Reloading the page signs you out, because tokens stay in memory only.</p>
          {/* ADR 008: Device ID sign-in creates a headless account tied to this browser. */}
          <PixelButton disabled={signingIn} onClick={() => void guestLogin()}>
            Play as guest
          </PixelButton>
          <p className="title__hint">No account needed. Guest progress lives in this browser only; keep it by upgrading it to a full account on the Account screen.</p>
        </div>
        {import.meta.env.DEV ? <DevSignIn disabled={signingIn} /> : null}
      </div>
    </main>
  );
}

// Cut-line (Phase 1, ADR 001): the password grant for test accounts, compiled into dev builds only.
function DevSignIn({ disabled }: { disabled: boolean }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  return (
    <form
      className="title__dev"
      aria-labelledby="dev-title"
      onSubmit={(event) => {
        event.preventDefault();
        void devPasswordLogin(username, password);
      }}
    >
      <h2 id="dev-title" className="title__dev-title">
        Test account (dev only)
      </h2>
      <p className="title__hint">The namespace test accounts sign in here. Production builds keep only the buttons above.</p>
      <Field id="dev-username" label="Email or username">
        <input autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} />
      </Field>
      <Field id="dev-password" label="Password">
        <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <div>
        <PixelButton type="submit" disabled={disabled}>
          Sign in (dev only)
        </PixelButton>
      </div>
    </form>
  );
}
