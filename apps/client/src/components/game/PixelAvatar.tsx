import type { AvatarBackground, AvatarIcon } from '@rps-arena/shared/profile';
import { ChipIcon, CoinIcon, MoveIcon, TrophyIcon } from '../pixel-art/icons';
import { cx } from '../ui/cx';

type Scale = 1 | 2 | 3 | 4;

// A player's pixel avatar (ADR 011): one existing sprite on a material background, inside the notched pixel frame.
// No new artwork: the icons are the move, chip, coin, and trophy sprites the game already draws.
export function PixelAvatar({ icon, bg, scale = 2, label }: { icon: AvatarIcon; bg: AvatarBackground; scale?: Scale; label?: string }) {
  const art =
    icon === 'chip' ? <ChipIcon scale={scale} /> : icon === 'coin' ? <CoinIcon scale={scale} /> : icon === 'trophy' ? <TrophyIcon scale={scale} /> : <MoveIcon move={icon} scale={scale} />;
  return (
    <span className={cx('px-avatar', `px-avatar--${bg}`, `px-avatar--x${scale}`)} role="img" aria-label={label ?? `Avatar: ${icon} on ${bg}`} data-avatar-icon={icon} data-avatar-bg={bg}>
      <span aria-hidden="true">{art}</span>
    </span>
  );
}
