import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

export type BadgeTone = 'neutral' | 'win' | 'lose' | 'draw' | 'coin' | 'info';

export interface PixelBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  icon?: ReactNode;
}

// A labelled status chip. The text always carries the meaning; the tone colour only repeats it.
export function PixelBadge({ tone = 'neutral', icon, className, children, ...rest }: PixelBadgeProps) {
  return (
    <span className={cx('px-badge', `px-badge--${tone}`, className)} {...rest}>
      {icon ? (
        <span className="px-badge__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  );
}
