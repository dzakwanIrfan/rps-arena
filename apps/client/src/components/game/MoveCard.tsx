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
  stamp,
  flip = false,
  skin,
}: {
  // claim and lock: Liar's Table; pick: the classic duel's one move.
  kind: 'claim' | 'lock' | 'pick';
  move: Move | null;
  // empty: nothing played yet; down: played but hidden; up: shown.
  state: 'empty' | 'down' | 'up';
  role?: string;
  // After a reveal: whether this claim matched the lock (ADR 010). Always words, never colour alone.
  stamp?: 'honest' | 'bluff' | null;
  // Turning over right now (the cards_flip beat); the CSS animation only runs with motion allowed.
  flip?: boolean;
  // A skin SKU for the drawing only. Never written as data-skin: before the referee decides, a non-empty data-skin
  // in the Arena counts as a leak (scripts/e2e-skins.mjs).
  skin?: string | null;
}) {
  const caption = kind === 'claim' ? 'Claim' : kind === 'lock' ? 'Lock' : 'Pick';
  return (
    <figure
      className={cx('move-card', `move-card--${state}`, flip && 'move-card--flip', stamp && `move-card--${stamp}`)}
      data-card-kind={kind}
      data-face={state}
      {...(state === 'up' && move ? { 'data-move': move } : {})}
      {...(role && state === 'up' ? { 'data-role': role } : {})}
    >
      <div className="move-card__face">
        {state === 'up' && move ? <MoveIcon move={move} skin={skin} scale={2} /> : state === 'down' ? kind === 'lock' ? <LockIcon scale={2} /> : <CardBackIcon scale={2} /> : null}
      </div>
      {stamp ? (
        <span className="move-card__stamp" data-stamp={stamp}>
          {stamp === 'bluff' ? 'BLUFF' : 'HONEST'}
        </span>
      ) : null}
      <figcaption className="move-card__caption">
        {caption}
        <span className="move-card__value">{state === 'up' && move ? move : state === 'down' ? 'hidden' : 'none yet'}</span>
      </figcaption>
    </figure>
  );
}
