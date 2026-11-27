import type { HouseRule } from '@rps-arena/shared/liars';
import type { Move } from '@rps-arena/shared/types';
import { MoveIcon } from '../pixel-art/icons';
import { cx } from '../ui/cx';
import { formatDuration } from '../../lib/time';

export type HandResult = 'win' | 'lose' | 'draw';

// Five pips: hands already revealed (win, lose, draw in words for screen readers), the current one, and the rest.
// Each revealed pip carries data-hand (E2E contract: one per revealed hand).
export function HandTrack({ total, current, results }: { total: number; current: number | null; results: HandResult[] }) {
  const pips = Array.from({ length: total }, (_, i) => i + 1);
  const word: Record<HandResult, string> = { win: 'you won', lose: 'they won', draw: 'draw' };
  return (
    <ol className="hand-track" aria-label="Hands">
      {pips.map((n) => {
        const result = results[n - 1];
        const isCurrent = !result && n === current;
        return (
          <li
            key={n}
            className={cx('hand-track__pip', result ? `hand-track__pip--${result}` : isCurrent ? 'hand-track__pip--current' : 'hand-track__pip--next')}
            {...(result ? { 'data-hand': String(n) } : {})}
            aria-current={isCurrent ? 'step' : undefined}
          >
            <span aria-hidden="true">{n}</span>
            <span className="sr-only">{`Hand ${n}: ${result ? word[result] : isCurrent ? 'now' : 'to come'}`}</span>
          </li>
        );
      })}
    </ol>
  );
}

// The house rule the Session Manager override drew for this table: a short label, the full rule on demand.
export function HouseRulePlaque({ rule, label, detail, bannedMove }: { rule: HouseRule | null; label: string; detail: string; bannedMove: Move | null }) {
  return (
    <details className={cx('plaque', 'px-frame', rule === 'NONE' && 'plaque--plain')} data-house-rule={rule ?? ''}>
      <summary className="plaque__summary">
        {bannedMove ? <MoveIcon move={bannedMove} scale={1} lose /> : null}
        <span>{label}</span>
      </summary>
      <p className="plaque__detail">{detail}</p>
    </details>
  );
}

// Time left in the phase as ten pixel segments and the seconds. Not a live region: a ticking announcement would talk
// over everything else.
export function PhaseMeter({ deadline, now, totalMs }: { deadline: number; now: number; totalMs: number }) {
  const leftMs = Math.max(0, deadline - now);
  const filled = Math.ceil((Math.min(leftMs, totalMs) / totalMs) * 10);
  const urgent = leftMs <= 10_000;
  return (
    <div className={cx('phase-meter', urgent && 'phase-meter--urgent')} data-urgent={urgent ? 'true' : 'false'}>
      <span className="phase-meter__bar" aria-hidden="true">
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className={cx('phase-meter__seg', i < filled && 'is-on')} />
        ))}
      </span>
      <span className="phase-meter__time">
        <span className="sr-only">Time left in this phase: </span>
        {formatDuration(leftMs / 1000)}
      </span>
    </div>
  );
}
