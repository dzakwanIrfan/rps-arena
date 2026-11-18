import { cx } from '../ui/cx';
import { ROLES, spriteToPaths, type Sprite } from './sprite';

export interface PixelSpriteProps {
  sprite: Sprite;
  // Integer scale only, so every sprite pixel lands on whole screen pixels and stays crisp.
  scale?: 1 | 2 | 3 | 4;
  className?: string;
  // With a title the sprite is an image with a name; without one it is decoration hidden from assistive tech.
  title?: string;
}

export function PixelSprite({ sprite, scale = 2, className, title }: PixelSpriteProps) {
  const paths = spriteToPaths(sprite);
  return (
    <svg
      className={cx('px-sprite', className)}
      viewBox={`0 0 ${sprite.w} ${sprite.h}`}
      width={sprite.w * scale}
      height={sprite.h * scale}
      shapeRendering="crispEdges"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      {ROLES.map((role) => (paths[role] ? <path key={role} d={paths[role]} fill={`var(--px-${role})`} /> : null))}
    </svg>
  );
}
