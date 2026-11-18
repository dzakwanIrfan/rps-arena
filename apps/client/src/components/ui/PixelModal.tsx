import { useEffect, useId, useRef, type ReactNode } from 'react';

export interface PixelModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  actions: ReactNode;
}

// The native <dialog> gives a focus trap, Escape to close, and focus back on the trigger without extra code.
export function PixelModal({ open, title, onClose, children, actions }: PixelModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} className="px-modal px-frame" aria-labelledby={titleId} onClose={onClose}>
      <div className="px-modal__body">
        <h2 id={titleId} className="px-modal__title">
          {title}
        </h2>
        {children}
        <div className="px-modal__actions">{actions}</div>
      </div>
    </dialog>
  );
}
