import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { EditRule } from '../../ags/account';
import { PixelButton } from '../../components/ui/PixelButton';

// One profile field (ADR 011): its value, then "Edit" opens the form in place. Escape or Cancel closes it and puts
// focus back on "Edit". A field the namespace locks shows why instead of a button that would fail.
export function EditableRow({
  id,
  label,
  value,
  rule,
  editing,
  onEdit,
  onCancel,
  children,
}: {
  id: string;
  label: string;
  value: string;
  rule: EditRule;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const editButton = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLDivElement>(null);
  const wasEditing = useRef(editing);

  useEffect(() => {
    if (editing && !wasEditing.current) form.current?.querySelector<HTMLElement>('input, select')?.focus();
    if (!editing && wasEditing.current) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onCancel();
    }
  };

  return (
    <div className="edit-row" data-edit-row={id} data-editing={editing ? 'true' : 'false'}>
      <div className="edit-row__view">
        <div className="edit-row__text">
          <p className="edit-row__label">{label}</p>
          <p className="edit-row__value">{value || 'Not set'}</p>
        </div>
        {rule.kind === 'unlimited' && !editing ? (
          <PixelButton ref={editButton} onClick={onEdit} aria-label={`Edit ${label.toLowerCase()}`}>
            Edit
          </PixelButton>
        ) : null}
      </div>
      {rule.kind === 'locked' ? <p className="edit-row__note">Set when the account was created. Only an admin can change it now.</p> : null}
      {rule.kind === 'wait' ? (
        <p className="edit-row__note">
          You can change this again on{' '}
          {new Date(rule.nextAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.
        </p>
      ) : null}
      {editing ? (
        <div ref={form} className="edit-row__form" onKeyDown={onKeyDown}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
