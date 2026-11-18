import type { MeResponse } from '@rps-arena/shared/types';
import { useEffect, useState } from 'react';
import { refreshNow, type Session } from '../ags/auth';
import { describeError } from '../ags/errors';
import { loadOrCreateProfile, type ProfileSummary } from '../ags/profile';
import { fetchMe } from '../api';
import { useAuth } from '../useAuth';
import { ScoreRow as Row } from '../components/ui/ScoreRow';
import { SignOutButton } from '../shell/SignOutButton';
import { ThemeToggle } from '../shell/ThemeToggle';

type Load<T> = { kind: 'idle' } | { kind: 'loading' } | { kind: 'ready'; value: T } | { kind: 'error'; message: string };

export function AccountPanel() {
  const auth = useAuth();
  return (
    <section className="panel" aria-labelledby="account-title">
      <h2 id="account-title">Account</h2>
      {auth.kind === 'signed-in' ? <SignedIn session={auth.session} /> : null}
    </section>
  );
}

function SignedIn({ session }: { session: Session }) {
  const now = useNow(1_000);
  const [profile, setProfile] = useState<Load<ProfileSummary>>({ kind: 'loading' });
  const [me, setMe] = useState<Load<MeResponse>>({ kind: 'idle' });
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadOrCreateProfile(session.userId).then(
      (value) => !cancelled && setProfile({ kind: 'ready', value }),
      (err: unknown) => !cancelled && setProfile({ kind: 'error', message: describeError(err, 'Loading the Basic profile') }),
    );
    return () => {
      cancelled = true;
    };
  }, [session.userId]);

  async function askBackend() {
    setMe({ kind: 'loading' });
    try {
      setMe({ kind: 'ready', value: await fetchMe() });
    } catch (err) {
      setMe({ kind: 'error', message: describeError(err, 'The backend check') });
    }
  }

  async function refresh() {
    setRefreshing(true);
    await refreshNow();
    setRefreshing(false);
  }

  return (
    <>
      <dl className="score">
        <Row label="Display name" value={session.displayName ?? 'not loaded'} />
        <Row label="User ID" value={session.userId} />
        <Row label="Token expires in" value={formatDuration(Math.max(0, Math.round((session.expiresAtMs - now) / 1000)))} />
        <Row label="Token refreshes" value={String(session.refreshCount)} />
        <Row label="Basic profile" value={profileText(profile)} />
        <Row label="Backend /me" value={meText(me, session.userId)} />
      </dl>
      {profile.kind === 'error' ? (
        <p className="error" role="alert">
          {profile.message}
        </p>
      ) : null}
      {me.kind === 'error' ? (
        <p className="error" role="alert">
          {me.message}
        </p>
      ) : null}
      <div className="actions">
        <button type="button" className="btn" disabled={refreshing} onClick={() => void refresh()}>
          {refreshing ? 'Refreshing…' : 'Refresh token now'}
        </button>
        <button type="button" className="btn" disabled={me.kind === 'loading'} onClick={() => void askBackend()}>
          Ask the backend who I am
        </button>
        <ThemeToggle />
        <SignOutButton />
      </div>
    </>
  );
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  return `${minutes}:${String(totalSeconds % 60).padStart(2, '0')}`;
}

function profileText(profile: Load<ProfileSummary>): string {
  if (profile.kind === 'ready') {
    const language = profile.value.language ?? 'no language';
    return profile.value.created ? `created now (${language})` : `loaded (${language})`;
  }
  return profile.kind === 'error' ? 'failed, see below' : 'loading…';
}

function meText(me: Load<MeResponse>, tokenUserId: string): string {
  if (me.kind === 'idle') return 'not checked yet';
  if (me.kind === 'loading') return 'checking…';
  if (me.kind === 'error') return 'failed, see below';
  return me.value.userId === tokenUserId ? 'verified, same userId as the token' : `verified, but userId ${me.value.userId} differs`;
}
