import type { ReactNode } from 'react';
import type { AvatarBackground, AvatarIcon } from '@rps-arena/shared/profile';
import { ChipIcon } from '../pixel-art/icons';
import { cx } from '../ui/cx';
import { PixelAvatar } from './PixelAvatar';

export type PodState = 'absent' | 'acting' | 'ready' | 'idle';

// One side of the table (ADR 010): who sits there, their chips, and whether they still owe this phase an action. The
// spotlight frame and the pip always say the same thing in words, never by colour alone.
export function PlayerPod({
  side,
  name,
  chips,
  state,
  label,
  spotlight,
  delta,
  avatar,
  children,
}: {
  side: 'you' | 'them';
  name: string;
  chips: number | null;
  state: PodState;
  label: string;
  spotlight: boolean;
  // Chips moving in or out right now: a floating +4 / -4 cue. `key` restarts its animation for each beat.
  delta?: { amount: number; key: string } | null;
  // The player's pixel avatar (ADR 011); decorative here, because the name next to it says who it is.
  avatar?: { icon: AvatarIcon; bg: AvatarBackground } | null;
  children?: ReactNode;
}) {
  return (
    <section
      className={cx('pod', 'px-frame', `pod--${side}`, spotlight && 'pod--spotlight')}
      aria-label={side === 'you' ? 'Your seat' : `${name}'s seat`}
      data-seat={side}
      data-pod-status={state}
      data-spotlight={spotlight ? 'true' : 'false'}
      {...(chips === null ? {} : { 'data-chips': String(chips) })}
    >
      <div className="pod__head">
        {avatar ? (
          <span className="pod__avatar" aria-hidden="true">
            <PixelAvatar icon={avatar.icon} bg={avatar.bg} scale={1} />
          </span>
        ) : null}
        <h3 className="pod__name">{name}</h3>
        {label ? (
          // An unwatched seat that still owes an action "thinks": three dots, three cycles, then still (R-39).
          <span className={cx('pod__pip', `pod__pip--${state}`, state === 'acting' && !spotlight && 'pod__pip--thinking')}>{label}</span>
        ) : null}
        {chips === null ? null : (
          <span className="pod__chips">
            <ChipIcon scale={2} />
            <span className="pod__chip-count">{chips}</span>
            {delta && delta.amount !== 0 ? (
              <span key={delta.key} className={cx('pod__delta', delta.amount > 0 ? 'pod__delta--in' : 'pod__delta--out')} aria-hidden="true">
                {delta.amount > 0 ? `+${delta.amount}` : `${delta.amount}`}
              </span>
            ) : null}
            <span className="sr-only"> chips</span>
          </span>
        )}
      </div>
      {children ? <div className="pod__cards">{children}</div> : null}
    </section>
  );
}
