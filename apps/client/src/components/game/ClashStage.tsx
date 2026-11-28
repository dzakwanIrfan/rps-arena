import type { Look } from '@rps-arena/shared/profile';
import type { Move } from '@rps-arena/shared/types';
import type { ClashFrame } from '../../match/clashSequencer';
import type { ClashKind, ClashWinner } from '../../match/clashScript';
import { CardBackIcon, MoveIcon } from '../pixel-art/icons';
import { cx } from '../ui/cx';
import { PixelAvatar } from './PixelAvatar';

// ADR 013: the clash of the classic duel (docs/rematch-clash-audio/03). Decorative: the verdict stamp and the
// captions under it say the same thing in words, so the whole stage is hidden from assistive tech. The beats come
// from match/clashScript.ts; the CSS in styles/game.css times each move with the same tokens.
//
// Perspective (03 §3): you are always on the left, the opponent on the right; the winner moves toward the loser; your
// move wears the terracotta selection frame; the loser turns ash at the impact.

export interface ClashSide {
  name: string;
  move: Move;
  skin?: string | null;
  look?: Look | null;
}

// Horizontal speed lines behind the attacker: lengths in sprite pixels, drawn on whole pixels.
const LINES = [
  { y: 6, w: 18 },
  { y: 14, w: 28 },
  { y: 22, w: 12 },
  { y: 30, w: 24 },
  { y: 38, w: 16 },
];

export function ClashStage({ you, them, kind, winner, frame }: { you: ClashSide; them: ClashSide; kind: ClashKind; winner: ClashWinner; frame: ClashFrame }) {
  const playing = frame !== null && frame !== 'done';
  return (
    <div
      className={cx('clash-stage', `clash-stage--${kind}`, `clash-stage--winner-${winner}`, playing && 'clash-stage--playing')}
      aria-hidden="true"
      data-clash={playing ? 'playing' : 'done'}
      data-clash-kind={kind}
      data-clash-winner={winner}
      data-clash-beat={frame ?? 'done'}
    >
      <Half side="you" who={you} attacking={winner === 'you' || winner === 'none'} />
      <Half side="them" who={them} attacking={winner === 'them' || winner === 'none'} />
      <span className="clash-stage__vs">VS</span>
      {(['you', 'them'] as const).map((side) =>
        winner === side || winner === 'none' ? (
          <svg key={side} className={cx('clash-stage__lines', `clash-stage__lines--${side}`)} viewBox="0 0 32 44" width="64" height="88" shapeRendering="crispEdges">
            {LINES.map((l) => (
              <rect key={l.y} x={side === 'you' ? 32 - l.w : 0} y={l.y} width={l.w} height="2" />
            ))}
          </svg>
        ) : null,
      )}
      <Actor side="you" who={you} loser={winner === 'them'} mine />
      <Actor side="them" who={them} loser={winner === 'you'} />
    </div>
  );
}

function Half({ side, who, attacking }: { side: 'you' | 'them'; who: ClashSide; attacking: boolean }) {
  return (
    <div className={cx('clash-stage__half', `clash-stage__half--${side}`, attacking && 'clash-stage__half--attacker')}>
      {who.look ? <PixelAvatar icon={who.look.icon} bg={who.look.bg} scale={1} /> : null}
      <span className="clash-stage__name">{who.name}</span>
    </div>
  );
}

function Actor({ side, who, loser, mine = false }: { side: 'you' | 'them'; who: ClashSide; loser: boolean; mine?: boolean }) {
  return (
    <div className={cx('clash-actor', `clash-actor--${side}`, loser && 'clash-actor--loser', mine && 'clash-actor--mine')}>
      <span className="clash-actor__back">
        <CardBackIcon scale={3} />
      </span>
      <span className="clash-actor__face">
        <MoveIcon move={who.move} skin={who.skin} scale={3} />
      </span>
    </div>
  );
}
