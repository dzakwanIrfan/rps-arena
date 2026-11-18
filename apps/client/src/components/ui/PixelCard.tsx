import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

export interface PixelCardProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  // The id ties the heading to the section (aria-labelledby), so screen readers announce the card by its title.
  titleId: string;
  title: ReactNode;
  icon?: ReactNode;
  variant?: 'surface' | 'raised' | 'sunken';
  // Screens use h2; cards nested inside a screen use h3.
  level?: 2 | 3;
  aside?: ReactNode;
}

export function PixelCard({ titleId, title, icon, variant = 'surface', level = 2, aside, className, children, ...rest }: PixelCardProps) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <section className={cx('px-card', 'px-frame', `px-card--${variant}`, className)} aria-labelledby={titleId} {...rest}>
      <div className="px-card__head">
        {icon ? (
          <span className="px-card__icon" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <Heading id={titleId} className={cx('px-card__title', level === 3 && 'px-card__title--small')} tabIndex={-1}>
          {title}
        </Heading>
        {aside ? <div className="px-card__aside">{aside}</div> : null}
      </div>
      {children}
    </section>
  );
}
