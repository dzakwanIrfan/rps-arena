import type { ReactNode } from 'react';

export interface Row {
  key: string;
  name: ReactNode;
  icon?: ReactNode;
  // Secondary text (presence, price, progress); rendered in .presence, which the E2E scripts read.
  meta?: ReactNode;
  actions?: ReactNode;
  // data-* attributes the E2E scripts select rows by (data-user-id, data-session-id, data-sku).
  data?: Record<`data-${string}`, string>;
  current?: boolean;
}

export interface RowListProps {
  title?: string;
  empty: ReactNode;
  rows: Row[];
  ordered?: boolean;
}

// One titled list with one empty state, replacing the seven hand-written variants found in UX_AUDIT.md (D-03).
export function RowList({ title, empty, rows, ordered = false }: RowListProps) {
  const List = ordered ? 'ol' : 'ul';
  return (
    <div className="px-rowlist">
      {title ? <h3 className="px-rowlist__title">{title}</h3> : null}
      {rows.length === 0 ? (
        <p className="status-line">{empty}</p>
      ) : (
        <List className="px-rows">
          {rows.map((row) => (
            <li key={row.key} className={row.current ? 'is-current' : undefined} {...row.data}>
              <span className="person-name">
                {row.icon ? (
                  <span className="px-rows__icon" aria-hidden="true">
                    {row.icon}
                  </span>
                ) : null}
                {row.name}
              </span>
              {row.meta || row.actions ? (
                <span className="row-actions">
                  {row.meta ? <span className="presence">{row.meta}</span> : null}
                  {row.actions}
                </span>
              ) : null}
            </li>
          ))}
        </List>
      )}
    </div>
  );
}
