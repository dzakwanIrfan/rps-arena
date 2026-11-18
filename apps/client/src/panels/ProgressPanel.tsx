import { useEffect, useState } from 'react';
import { describeError } from '../ags/errors';
import { myAchievements, myRank, myStats, topWinners, type AchievementView, type RankRow, type StatValues } from '../ags/progression';
import { displayNameOf, resolveDisplayNames } from '../ags/users';
import { useAuth } from '../useAuth';
import { useMatch } from '../useMatch';
import { ScoreRow } from '../components/ui/ScoreRow';

interface Progress {
  stats: StatValues;
  top: RankRow[];
  rank: { rank: number; point: number } | null;
  achievements: AchievementView[];
}

type Load = { kind: 'loading' } | { kind: 'ready'; value: Progress } | { kind: 'error'; message: string };

// Stats, leaderboard, and achievements update in AGS a moment after the backend increments the stat.
const REFRESH_AFTER_MATCH_MS = 3_000;

export function ProgressPanel() {
  const auth = useAuth();
  const { match } = useMatch();
  const userId = auth.kind === 'signed-in' ? auth.session.userId : null;
  const resolvedSession = match.phase === 'resolved' ? match.sessionId : null;
  const [load, setLoad] = useState<Load>({ kind: 'loading' });

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const fetchAll = async () => {
      try {
        const [stats, top, rank, achievements] = await Promise.all([myStats(), topWinners(), myRank(userId), myAchievements(userId)]);
        await resolveDisplayNames(top.map((r) => r.userId)).catch(() => undefined);
        if (!cancelled) setLoad({ kind: 'ready', value: { stats, top, rank, achievements } });
      } catch (err) {
        if (!cancelled) setLoad({ kind: 'error', message: describeError(err, 'Loading your progress') });
      }
    };
    const timer = setTimeout(() => void fetchAll(), resolvedSession ? REFRESH_AFTER_MATCH_MS : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [userId, resolvedSession]);

  return (
    <section className="panel" aria-labelledby="progress-title" data-progress-state={userId ? load.kind : 'signed-out'}>
      <h2 id="progress-title">Progress</h2>
      {!userId ? <p className="status-line">Sign in to see your wins, rank, and achievements.</p> : <ProgressBody load={load} me={userId} />}
    </section>
  );
}

function ProgressBody({ load, me }: { load: Load; me: string }) {
  if (load.kind === 'loading') {
    return (
      <p className="status-line" role="status">
        Loading stats, leaderboard, and achievements…
      </p>
    );
  }
  if (load.kind === 'error') {
    return (
      <p className="error" role="alert">
        {load.message} The stats, leaderboard, and achievements come from the Phase 5 Admin Portal setup.
      </p>
    );
  }
  const { stats, top, rank, achievements } = load.value;
  return (
    <>
      <dl className="score">
        <ScoreRow label="Wins" value={String(stats.wins)} />
        <ScoreRow label="Matches" value={String(stats.matches)} />
        <ScoreRow label="All-time rank" value={rank ? `#${rank.rank} (${rank.point} wins)` : 'not ranked yet'} />
      </dl>
      <h3>Top winners</h3>
      {top.length === 0 ? (
        <p className="status-line">Nobody has won yet. The first win puts its player at the top.</p>
      ) : (
        <ol className="people ranking">
          {top.map((row, i) => (
            <li key={row.userId}>
              <span className="person-name">
                {i + 1}. {displayNameOf(row.userId) ?? row.userId}
                {row.userId === me ? ' (you)' : ''}
              </span>
              <span className="presence">{row.point} wins</span>
            </li>
          ))}
        </ol>
      )}
      <h3>Achievements</h3>
      {achievements.length === 0 ? (
        <p className="status-line">No achievement progress yet. Win a match to unlock the first one.</p>
      ) : (
        <ul className="people">
          {achievements.map((a) => (
            <li key={a.code}>
              <span className="person-name">{a.code}</span>
              <span className="presence">{a.unlocked ? 'unlocked' : `in progress (${a.progress})`}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
