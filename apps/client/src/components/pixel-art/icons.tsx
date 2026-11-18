import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import type { Move } from '@rps-arena/shared/types';
import type { Connection } from '../../ags/lobby';
import type { ScreenId } from '../../shell/screens';
import { cx } from '../ui/cx';
import { PixelSprite, type PixelSpriteProps } from './PixelSprite';
import type { Sprite } from './sprite';
import {
  COIN,
  ENVELOPE,
  ICON_ACCOUNT,
  ICON_ARENA,
  ICON_FRIENDS,
  ICON_LOG,
  ICON_PROGRESS,
  ICON_STORE,
  PAPER,
  ROCK,
  SCISSORS,
  SIGNAL_CONNECTING,
  SIGNAL_OFFLINE,
  SIGNAL_ONLINE,
  TROPHY,
} from './sprites';
import { LOGO_BAR, LOGO_MARK, LOGO_TITLE } from './wordmark';

type Scale = PixelSpriteProps['scale'];

const MOVE_SPRITES: Record<Move, Sprite> = { rock: ROCK, paper: PAPER, scissors: SCISSORS };

// Which skin repaints which move. The SKU comes from ags-config; only the rock has a skin today.
const SKIN_CLASS: Record<string, { move: Move; className: string }> = {
  [AGS_CONFIG.itemSkus.skinRockGold]: { move: 'rock', className: 'px-skin-gold' },
};

export function MoveIcon({ move, skin, lose = false, scale = 3, title }: { move: Move; skin?: string | null; lose?: boolean; scale?: Scale; title?: string }) {
  const skinned = skin ? SKIN_CLASS[skin] : undefined;
  return (
    <PixelSprite
      sprite={MOVE_SPRITES[move]}
      scale={scale}
      title={title}
      className={cx(`px-${move}`, skinned?.move === move && skinned.className, lose && 'px-lose')}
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
export const InviteIcon = ({ scale = 2 }: { scale?: Scale }) => <PixelSprite sprite={ENVELOPE} scale={scale} className="px-envelope" />;

export function ConnectionIcon({ kind, scale = 2 }: { kind: Connection['kind']; scale?: Scale }) {
  if (kind === 'connected') return <PixelSprite sprite={SIGNAL_ONLINE} scale={scale} className="px-signal-online" />;
  if (kind === 'offline') return <PixelSprite sprite={SIGNAL_OFFLINE} scale={scale} className="px-signal-offline" />;
  return <PixelSprite sprite={SIGNAL_CONNECTING} scale={scale} className="px-signal-connecting" />;
}

const LOGOS = { title: LOGO_TITLE, bar: LOGO_BAR, mark: LOGO_MARK } as const;

// Decorative drawing; the surrounding heading carries the name "RPS Arena" as text.
export function Logo({ variant, scale = 2 }: { variant: keyof typeof LOGOS; scale?: Scale }) {
  return <PixelSprite sprite={LOGOS[variant]} scale={scale} className="px-logo" />;
}
