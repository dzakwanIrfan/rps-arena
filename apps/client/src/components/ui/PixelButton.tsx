import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cx } from './cx';

export interface PixelButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'md' | 'lg';
  icon?: ReactNode;
  // A toggle keeps one label and reports its state through aria-pressed (WAI-ARIA APG button pattern).
  pressed?: boolean;
  type?: 'button' | 'submit';
  // React 19 passes ref as a plain prop; it reaches the <button> through the rest spread (focus return, ADR 011).
  ref?: Ref<HTMLButtonElement>;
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
