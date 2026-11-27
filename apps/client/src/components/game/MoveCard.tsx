import type { Move } from '@rps-arena/shared/types';
import { CardBackIcon, LockIcon, MoveIcon } from '../pixel-art/icons';
import { cx } from '../ui/cx';

// A claim or a lock on the table (ADR 010). Face down it shows only the card back: no move name anywhere in the DOM,
// so a hidden card can never leak (data-move exists only when the card is face up).
export function MoveCard({
  kind,
  move,
  state,
  role,
}: {
  kind: 'claim' | 'lock';
  move: Move | null;
  // empty: nothing played yet; down: played but hidden; up: shown.
  state: 'empty' | 'down' | 'up';
  role?: string;
}) {
  const caption = kind === 'claim' ? 'Claim' : 'Lock';
  return (
    <figure
      className={cx('move-card', `move-card--${state}`)}
      data-card-kind={kind}
      data-face={state}
      {...(state === 'up' && move ? { 'data-move': move } : {})}
      {...(role && state === 'up' ? { 'data-role': role } : {})}
    >
      <div className="move-card__face">
        {state === 'up' && move ? <MoveIcon move={move} scale={2} /> : state === 'down' ? kind === 'lock' ? <LockIcon scale={2} /> : <CardBackIcon scale={2} /> : null}
      </div>
      <figcaption className="move-card__caption">
        {caption}
        <span className="move-card__value">{state === 'up' && move ? move : state === 'down' ? 'hidden' : 'none yet'}</span>
      </figcaption>
    </figure>
  );
}
