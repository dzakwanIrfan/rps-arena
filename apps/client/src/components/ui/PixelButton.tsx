import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

export interface PixelButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'md' | 'lg';
  icon?: ReactNode;
  // A toggle keeps one label and reports its state through aria-pressed (WAI-ARIA APG button pattern).
  pressed?: boolean;
  type?: 'button' | 'submit';
}

export function PixelButton({ variant = 'secondary', size = 'md', icon, pressed, type = 'button', className, children, ...rest }: PixelButtonProps) {
  return (
    <button
      type={type}
      className={cx('px-btn', 'px-frame', `px-btn--${variant}`, `px-btn--${size}`, className)}
      aria-pressed={pressed === undefined ? undefined : pressed}
      {...rest}
    >
      {icon ? (
        <span className="px-btn__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      {children}
    </button>
  );
}
