import type { Move } from '@rps-arena/shared/types';
import type { Connection } from '../../ags/lobby';
import type { ScreenId } from '../../shell/screens';
import { cx } from '../ui/cx';
import { PixelSprite, type PixelSpriteProps } from './PixelSprite';
import { skinArtFor } from './skins';
import type { Sprite } from './sprite';
import {
  CARD_BACK,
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
  SIGNAL_ONLINE,
  TROPHY,
} from './sprites';
import { LOGO_BAR, LOGO_EMBLEM, LOGO_TITLE } from './wordmark';

type Scale = PixelSpriteProps['scale'];

const MOVE_SPRITES: Record<Move, Sprite> = { rock: ROCK, paper: PAPER, scissors: SCISSORS };

// A move, optionally wearing a skin (ADR 006): its own drawing or the move's drawing in another palette. A skin for
// another move is ignored. Losing fades any skin to ash; the "You lose" text carries the meaning.
export function MoveIcon({ move, skin, lose = false, scale = 3, title }: { move: Move; skin?: string | null; lose?: boolean; scale?: Scale; title?: string }) {
  const art = skinArtFor(move, skin);
  return (
    <PixelSprite
      sprite={art?.sprite ?? MOVE_SPRITES[move]}
      scale={scale}
      title={title}
      className={cx(`px-${move}`, art?.className, lose && 'px-lose')}
    />
  );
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
