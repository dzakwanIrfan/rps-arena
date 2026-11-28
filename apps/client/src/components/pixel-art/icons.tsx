import type { Move } from '@rps-arena/shared/types';
import type { Connection } from '../../ags/lobby';
import type { ScreenId } from '../../shell/screens';
import { cx } from '../ui/cx';
import { PixelSprite, type PixelSpriteProps } from './PixelSprite';
import { skinArtFor } from './skins';
import type { Sprite } from './sprite';
import {
  CARD_BACK,
  IMPACT_STAR,
  INK_SWASH,
  OFUDA,
  PAPER_CUT_A,
  PAPER_CUT_B,
  RING_1,
  RING_2,
  RING_3,
  ROCK_SEALED,
  SCISSORS_BROKEN,
  SCISSORS_CLOSED,
  SHARD,
  SLASH,
  SPARK_L,
  SPARK_S,
  CHIP,
  COIN,
  LOCK,
  ENVELOPE,
  ICON_ACCOUNT,
  ICON_ARENA,
  ICON_FRIENDS,
  ICON_LOG,
  ICON_PROGRESS,
  ICON_STORE,
  PAPER,
  PLATFORM_CHAT,
  PLATFORM_DEVICE,
  ROCK,
  SCISSORS,
  SIGNAL_CONNECTING,
  SIGNAL_OFFLINE,
  SPEAKER,
  SPEAKER_OFF,
  SIGNAL_ONLINE,
  TROPHY,
} from './sprites';
import { LOGO_BAR, LOGO_EMBLEM, LOGO_TITLE } from './wordmark';

type Scale = PixelSpriteProps['scale'];

const MOVE_SPRITES: Record<Move, Sprite> = { rock: ROCK, paper: PAPER, scissors: SCISSORS };

// ADR 013: what a move looks like after a clash (docs/rematch-clash-audio/03 section 6). Each frame keeps the move's
// colour roles, so a palette-swap skin repaints it too.
export type MoveFrame = 'cut-a' | 'cut-b' | 'closed' | 'broken' | 'sealed';
const MOVE_FRAMES: Record<Move, Partial<Record<MoveFrame, Sprite>>> = {
  paper: { 'cut-a': PAPER_CUT_A, 'cut-b': PAPER_CUT_B },
  scissors: { closed: SCISSORS_CLOSED, broken: SCISSORS_BROKEN },
  rock: { sealed: ROCK_SEALED },
};

// A move, optionally wearing a skin (ADR 006): its own drawing or the move's drawing in another palette. A skin for
// another move is ignored. Losing fades any skin to ash; the "You lose" text carries the meaning. A clash frame
// (ADR 013) replaces the drawing for skins that repaint the move; skins with a drawing of their own keep it (the
// clash shows their result with overlays instead, 03 section 6.5).
export function MoveIcon({
  move,
  skin,
  lose = false,
  scale = 3,
  title,
  frame,
}: {
  move: Move;
  skin?: string | null;
  lose?: boolean;
  scale?: Scale;
  title?: string;
  frame?: MoveFrame;
}) {
  const art = skinArtFor(move, skin);
  const framed = frame && !art?.sprite ? MOVE_FRAMES[move][frame] : undefined;
  return (
    <PixelSprite
      sprite={art?.sprite ?? framed ?? MOVE_SPRITES[move]}
      scale={scale}
      title={title}
      className={cx(`px-${move}`, art?.className, framed === ROCK_SEALED && 'px-rock-sealed', lose && 'px-lose')}
    />
  );
}

// ADR 013: the pieces a clash throws around: always decorative (the verdict says what happened in words).
const CLASH_PIECES = {
  ofuda: { sprite: OFUDA, className: 'px-ofuda' },
  slash: { sprite: SLASH, className: 'px-slash' },
  'spark-s': { sprite: SPARK_S, className: 'px-spark' },
  'spark-l': { sprite: SPARK_L, className: 'px-spark' },
  shard: { sprite: SHARD, className: 'px-shard' },
  'ring-1': { sprite: RING_1, className: 'px-ring' },
  'ring-2': { sprite: RING_2, className: 'px-ring' },
  'ring-3': { sprite: RING_3, className: 'px-ring' },
  'impact-star': { sprite: IMPACT_STAR, className: 'px-impact' },
  'ink-swash': { sprite: INK_SWASH, className: 'px-ink' },
} as const;

export type ClashPiece = keyof typeof CLASH_PIECES;

export function ClashSprite({ piece, scale = 3, className }: { piece: ClashPiece; scale?: Scale; className?: string }) {
  return <PixelSprite sprite={CLASH_PIECES[piece].sprite} scale={scale} className={cx(CLASH_PIECES[piece].className, className)} />;
}

const SCREEN_SPRITES: Record<ScreenId, Sprite> = {
  arena: ICON_ARENA,
  friends: ICON_FRIENDS,
  progress: ICON_PROGRESS,
  store: ICON_STORE,
  account: ICON_ACCOUNT,
  log: ICON_LOG,
};

export function ScreenIcon({ screen, scale = 2 }: { screen: ScreenId; scale?: Scale }) {
  return <PixelSprite sprite={SCREEN_SPRITES[screen]} scale={scale} className={`px-icon-${screen}`} />;
}

export const CoinIcon = ({ scale = 2 }: { scale?: Scale }) => <PixelSprite sprite={COIN} scale={scale} className="px-coin" />;
export const TrophyIcon = ({ scale = 2 }: { scale?: Scale }) => <PixelSprite sprite={TROPHY} scale={scale} className="px-trophy" />;
// Liar's Table pieces (ADR 010). Decorative next to their text label; pass a title where the icon stands alone.
export const ChipIcon = ({ scale = 2 }: { scale?: Scale }) => <PixelSprite sprite={CHIP} scale={scale} className="px-chip" />;
export const CardBackIcon = ({ scale = 2 }: { scale?: Scale }) => <PixelSprite sprite={CARD_BACK} scale={scale} className="px-card-back" />;
export const LockIcon = ({ scale = 2 }: { scale?: Scale }) => <PixelSprite sprite={LOCK} scale={scale} className="px-lock" />;
// Sound on and off (ADR 014). Always inside a labelled button, so decorative.
export const SpeakerIcon = ({ muted, scale = 2 }: { muted: boolean; scale?: Scale }) =>
  muted ? <PixelSprite sprite={SPEAKER_OFF} scale={scale} className="px-speaker-off" /> : <PixelSprite sprite={SPEAKER} scale={scale} className="px-speaker" />;
export const InviteIcon = ({ scale = 2 }: { scale?: Scale }) => <PixelSprite sprite={ENVELOPE} scale={scale} className="px-envelope" />;

export function ConnectionIcon({ kind, scale = 2 }: { kind: Connection['kind']; scale?: Scale }) {
  if (kind === 'connected') return <PixelSprite sprite={SIGNAL_ONLINE} scale={scale} className="px-signal-online" />;
  if (kind === 'offline') return <PixelSprite sprite={SIGNAL_OFFLINE} scale={scale} className="px-signal-offline" />;
  return <PixelSprite sprite={SIGNAL_CONNECTING} scale={scale} className="px-signal-connecting" />;
}

// A linked sign-in (ADR 008), drawn by what it is: a device, a chat app. Platforms without a drawing get the account
// card. Always next to the platform name, so it is decorative.
const PLATFORM_ICONS: Record<string, { sprite: Sprite; className: string }> = {
  device: { sprite: PLATFORM_DEVICE, className: 'px-platform-device' },
  discord: { sprite: PLATFORM_CHAT, className: 'px-platform-discord' },
};

export function PlatformIcon({ platformId, scale = 2 }: { platformId: string; scale?: Scale }) {
  const icon = PLATFORM_ICONS[platformId] ?? { sprite: ICON_ACCOUNT, className: 'px-icon-account' };
  return <PixelSprite sprite={icon.sprite} scale={scale} className={icon.className} />;
}

const LOGOS = {
  title: { sprite: LOGO_TITLE, className: 'px-logo' },
  bar: { sprite: LOGO_BAR, className: 'px-logo' },
  emblem: { sprite: LOGO_EMBLEM, className: 'px-emblem' },
} as const;

// Decorative drawing; the surrounding heading carries the name "RPS Arena" as text.
export function Logo({ variant, scale = 2 }: { variant: keyof typeof LOGOS; scale?: Scale }) {
  return <PixelSprite sprite={LOGOS[variant].sprite} scale={scale} className={LOGOS[variant].className} />;
}
