import { displayNameOf } from '../ags/users';
import { PixelAvatar } from '../components/game/PixelAvatar';
import type { AchievementDefinition, AchievementView } from '../ags/progression';
import { ScreenIcon, TrophyIcon } from '../components/pixel-art/icons';
import { Notice } from '../components/ui/Notice';
import { PixelBadge } from '../components/ui/PixelBadge';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { RowList } from '../components/ui/RowList';
import { useLooks } from '../state/looks';
import { player, usePlayer } from '../state/player';
import { useAuth } from '../useAuth';

// Wins, rank, the top 10, and achievements, from the one player store. After a match it shows "Updating" while it
// waits for AGS, and Refresh re-reads on demand (UX-24); a new account never sees the previous one's numbers (UX-25).
export function ProgressPanel() {
  const auth = useAuth();
  const { progress, updating } = usePlayer();
  const me = auth.kind === 'signed-in' ? auth.session.userId : '';
  const lookFor = useLooks(progress.kind === 'ready' ? progress.value.top.map((row) => row.userId) : []);

  return (
    <PixelCard
      titleId="progress-title"
      title="Progress"
      icon={<ScreenIcon screen="progress" />}
      data-progress-state={progress.kind}
      aside={
        <>
          {updating ? <PixelBadge tone="info">Updating</PixelBadge> : null}
          <PixelButton disabled={updating || progress.kind === 'loading'} onClick={() => void player.refreshProgress()}>
            Refresh
          </PixelButton>
        </>
      }
    >
      {progress.kind === 'loading' ? (
        <p className="status-line" role="status">
          Loading your wins, rank, and achievements…
        </p>
      ) : null}
      {progress.kind === 'error' ? (
        <Notice tone="error" live={false} action={<span className="status-line">Try Refresh. If it keeps failing, the Log screen shows the Lobby state.</span>}>
          {progress.message}
        </Notice>
      ) : null}
      {progress.kind === 'ready' ? (
        <div className="progress">
          <dl className="scoreboard">
            <div className="scoreboard__cell">
              <dt>Wins</dt>
              <dd>{progress.value.stats.wins}</dd>
            </div>
            <div className="scoreboard__cell">
              <dt>Matches</dt>
              <dd>{progress.value.stats.matches}</dd>
            </div>
            <div className="scoreboard__cell">
              <dt>All-time rank</dt>
              <dd className={progress.value.rank ? undefined : 'scoreboard__none'}>{progress.value.rank ? `#${progress.value.rank.rank}` : 'not ranked'}</dd>
            </div>
          </dl>
          {!progress.value.rank ? <p className="status-line">Win one match to enter the all-time leaderboard.</p> : null}

          <RowList
            title="Top winners"
            ordered
            empty="Nobody has won yet. The first win puts its player at the top."
            rows={progress.value.top.map((row, i) => ({
              key: row.userId,
              icon: i === 0 ? <TrophyIcon scale={1} /> : undefined,
              name: (
                <span className="row-person">
                  {`${i + 1}. `}
                  <span aria-hidden="true">
                    <PixelAvatar icon={lookFor(row.userId).icon} bg={lookFor(row.userId).bg} scale={1} />
                  </span>
                  {`${displayNameOf(row.userId) ?? `player ${row.userId.slice(0, 6)}`}${row.userId === me ? ' (you)' : ''}`}
                </span>
              ),
              meta: `${row.point} ${row.point === 1 ? 'win' : 'wins'}`,
              current: row.userId === me,
            }))}
          />

          <RowList
            title="Achievements"
            empty="No achievement progress yet. Win a match to start the first one."
            rows={progress.value.achievements.map((a) => achievementRow(a, progress.value.definitions))}
          />
        </div>
      ) : null}
    </PixelCard>
  );
}

function achievementRow(a: AchievementView, definitions: AchievementDefinition[]) {
  const def = definitions.find((d) => d.code === a.code);
  const goal = def?.goal ?? null;
  // With a known goal, progress decides. AGS sends achievedAt "0001-01-01T00:00:00Z" (Go's zero time) for an
  // achievement not reached yet, which ags/progression.ts reads as unlocked (found live: ten-wins at 8 of 10).
  const done = goal !== null ? a.progress >= goal : a.unlocked;
  return {
    key: a.code,
    name: def?.name ?? a.code,
    meta: done ? (
      <PixelBadge tone="win">Unlocked</PixelBadge>
    ) : goal ? (
      <span className="pxbar-wrap">
        <PixelBar value={a.progress} max={goal} />
        {a.progress} of {goal}
      </span>
    ) : (
      `In progress (${a.progress})`
    ),
  };
}

// A segmented pixel bar. Decorative: the "1 of 10" text next to it carries the value.
function PixelBar({ value, max }: { value: number; max: number }) {
  const segments = Math.min(max, 10);
  const filled = Math.round((Math.min(value, max) / max) * segments);
  return (
    <span className="pxbar" aria-hidden="true">
      {Array.from({ length: segments }, (_, i) => (
        <span key={i} className={i < filled ? 'pxbar__seg is-filled' : 'pxbar__seg'} />
      ))}
    </span>
  );
}
