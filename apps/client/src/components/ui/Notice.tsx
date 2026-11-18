import type { ReactNode } from 'react';
import { cx } from './cx';

export interface NoticeProps {
  tone?: 'status' | 'error';
  children: ReactNode;
  // The next step the reader can take, such as a link or a button (R-27: what failed, what to do next).
  action?: ReactNode;
  onDismiss?: () => void;
  // Live announcement: errors interrupt (alert), status lines wait their turn (status). Off for static text.
  live?: boolean;
}

// The message sits in its own element (.error or .status-line), so the E2E scripts read it without the button labels.
export function Notice({ tone = 'status', children, action, onDismiss, live = true }: NoticeProps) {
  const role = live ? (tone === 'error' ? 'alert' : 'status') : undefined;
  return (
    <div className={cx('px-notice', `px-notice--${tone}`)}>
      <p className={tone === 'error' ? 'error' : 'status-line'} role={role}>
        {children}
      </p>
      {action || onDismiss ? (
        <div className="px-notice__actions">
          {action}
          {onDismiss ? (
            <button type="button" className="px-link" onClick={onDismiss}>
              Dismiss
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
