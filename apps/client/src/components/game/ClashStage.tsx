import type { Look } from '@rps-arena/shared/profile';
import type { Move } from '@rps-arena/shared/types';
import type { CSSProperties } from 'react';
import type { ClashFrame } from '../../match/clashSequencer';
import { clashParticles, type ClashKind, type ClashWinner } from '../../match/clashScript';
import { CardBackIcon, ClashSprite, MoveIcon, type MoveFrame } from '../pixel-art/icons';
import { skinArtFor } from '../pixel-art/skins';
import { cx } from '../ui/cx';
import { PixelAvatar } from './PixelAvatar';

// ADR 013: the clash of the classic duel (docs/rematch-clash-audio/03). Decorative: the verdict stamp and the
// captions under it say the same thing in words, so the whole stage is hidden from assistive tech. The beats come
// from match/clashScript.ts; the CSS in styles/game.css times each move with the same tokens.
//
// Perspective (03 §3): you are always on the left, the opponent on the right; the winner moves toward the loser; your
// move wears the terracotta selection frame; the loser turns ash at the impact.
//
// Every piece is in the DOM from the first frame. The CSS base rules draw the still final frame (what a skipped clash,
// a hidden Arena, and reduced motion show); the timeline only plays while `frame` is a beat.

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

// What each side turns into (03 §6): the attacker's frame during the blow, the loser's frame after it.
const ATTACK_FRAME: Partial<Record<ClashKind, MoveFrame>> = { slash: 'closed' };
const HIT_FRAME: Partial<Record<ClashKind, MoveFrame[]>> = { slash: ['cut-a', 'cut-b'], smash: ['broken'], seal: ['sealed'] };

export function ClashStage({
  you,
  them,
  kind,
  winner,
  frame,
  seed = 1,
}: {
  you: ClashSide;
  them: ClashSide;
  kind: ClashKind;
  winner: ClashWinner;
  frame: ClashFrame;
  // From "<sessionId>#<round>" (match/clashScript.ts seedFrom): the same burst on both screens.
  seed?: number;
}) {
  const playing = frame !== null && frame !== 'done';
  const loser = winner === 'you' ? 'them' : winner === 'them' ? 'you' : null;
  const at = loser ?? 'center';
  const defender = loser === 'you' ? you : loser === 'them' ? them : you;
  const particles = clashParticles(kind, defender.move, seed);
  return (
    <div
      className={cx('clash-stage', `clash-stage--${kind}`, `clash-stage--winner-${winner}`, playing && 'clash-stage--playing')}
      aria-hidden="true"
      data-clash={playing ? 'playing' : 'done'}
      data-clash-kind={kind}
      data-clash-winner={winner}
      data-clash-beat={frame ?? 'done'}
    >
      <Half side="you" who={you} />
      <Half side="them" who={them} />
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
      <Actor side="you" who={you} kind={kind} role={winner === 'you' ? 'attacker' : loser === 'you' ? 'loser' : 'even'} mine />
      <Actor side="them" who={them} kind={kind} role={winner === 'them' ? 'attacker' : loser === 'them' ? 'loser' : 'even'} />

      {/* The blow, at the loser (or the middle for a draw). */}
      <div className={cx('clash-fx', `clash-fx--at-${at}`)}>
        {kind === 'slash' ? (
          <span className="clash-fx__slash">
            <ClashSprite piece="slash" scale={3} />
          </span>
        ) : null}
        {kind === 'seal' ? (
          <>
            <span className="clash-fx__ofuda clash-fx__ofuda--a">
              <ClashSprite piece="ofuda" scale={3} />
            </span>
            <span className="clash-fx__ofuda clash-fx__ofuda--b">
              <ClashSprite piece="ofuda" scale={3} />
            </span>
          </>
        ) : null}
        {kind !== 'slash' ? (
          // Out from the impact for a smash or a draw; in toward the rock for a seal.
          (kind === 'seal' ? (['ring-3', 'ring-2', 'ring-1'] as const) : kind === 'smash' ? (['ring-1', 'ring-2', 'ring-3'] as const) : (['ring-1'] as const)).map(
            (piece, i) => (
              <span key={piece} className={cx('clash-fx__ring', `clash-fx__ring--${i + 1}`)}>
                <ClashSprite piece={piece} scale={2} />
              </span>
            ),
          )
        ) : null}
        {kind !== 'seal' ? (
          <span className="clash-fx__star">
            <ClashSprite piece="impact-star" scale={3} />
          </span>
        ) : null}
        {particles.map((p, i) => (
          <span key={i} className="clash-fx__particle" style={{ '--dx': `${p.dx}px`, '--dy': `${p.dy}px`, '--delay': `${p.delayMs}ms` } as CSSProperties}>
            <ClashSprite piece={p.piece === 'paper-fleck' ? 'shard' : p.piece} scale={2} className={p.piece === 'paper-fleck' ? 'px-paper-fleck' : undefined} />
          </span>
        ))}
      </div>

      {/* A local flash over the stage only, once (ADR 013); a seal presses in quietly, so it has none. */}
      {kind !== 'seal' ? <span className="clash-flash" /> : null}
    </div>
  );
}

function Half({ side, who }: { side: 'you' | 'them'; who: ClashSide }) {
  return (
    <div className={cx('clash-stage__half', `clash-stage__half--${side}`)}>
      {who.look ? <PixelAvatar icon={who.look.icon} bg={who.look.bg} scale={1} /> : null}
      <span className="clash-stage__name">{who.name}</span>
    </div>
  );
}

function Actor({ side, who, kind, role, mine = false }: { side: 'you' | 'them'; who: ClashSide; kind: ClashKind; role: 'attacker' | 'loser' | 'even'; mine?: boolean }) {
  // Skins with a drawing of their own keep it after the blow; the overlays show the result on them (03 §6.5).
  const ownDrawing = Boolean(skinArtFor(who.move, who.skin)?.sprite);
  const attackFrame = role === 'attacker' && !ownDrawing ? ATTACK_FRAME[kind] : undefined;
  const hitFrames = role === 'loser' && !ownDrawing ? (HIT_FRAME[kind] ?? []) : [];
  return (
    <div
      className={cx('clash-actor', `clash-actor--${side}`, `clash-actor--${role}`, role === 'loser' && 'clash-actor--loser', mine && 'clash-actor--mine', hitFrames.length > 0 && 'clash-actor--replaced')}
    >
      <span className="clash-actor__body">
        <span className="clash-actor__back">
          <CardBackIcon scale={3} />
        </span>
        <span className="clash-actor__face">
          <MoveIcon move={who.move} skin={who.skin} scale={3} />
        </span>
      </span>
      {attackFrame ? (
        <span className={cx('clash-actor__frame', `clash-actor__frame--${attackFrame}`)}>
          <MoveIcon move={who.move} skin={who.skin} frame={attackFrame} scale={3} />
        </span>
      ) : null}
      {hitFrames.map((f) => (
        <span key={f} className={cx('clash-actor__frame', `clash-actor__frame--${f}`)}>
          <MoveIcon move={who.move} skin={who.skin} frame={f} scale={3} />
        </span>
      ))}
    </div>
  );
}
