import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import '../../../styles/admin-view-dialog.css';

const FOCUSABLE = 'button:not([disabled]), a[href], select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface AdminViewDialogProps {
  titleId: string;
  isLightMode: boolean;
  tags: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

export function AdminViewDialog({ titleId, isLightMode, tags, footer, onClose, children }: AdminViewDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const returnFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      returnFocusTo?.focus({ preventScroll: true });
    };
  }, []);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    const first = items[0];
    const last = items[items.length - 1];
    if (!first) return;
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div className="rv-admin-view-layer">
      <button type="button" tabIndex={-1} aria-hidden="true" onClick={onClose} className="rv-admin-view-backdrop" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className={`rv-admin-view-dialog ${isLightMode ? 'is-light' : 'is-dark'}`}
      >
        <header className="rv-admin-view-header">
          <div className="rv-admin-view-tags">{tags}</div>
          <button type="button" onClick={onClose} aria-label="Close" className="rv-admin-view-close">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>
        <div className="rv-admin-view-body">{children}</div>
        {footer && <footer className="rv-admin-view-footer">{footer}</footer>}
      </div>
    </div>,
    document.body
  );
}
