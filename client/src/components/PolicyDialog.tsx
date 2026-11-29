import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import PolicyPage from '../pages/PolicyPage.tsx';

export type PolicyKind = 'terms' | 'privacy';

const TITLES: Record<PolicyKind, string> = {
  terms: 'Resort Terms of Stay',
  privacy: 'Privacy Policy',
};

// The terms open at the downpayment rules, and the privacy text opens at its own section.
const START_SECTION: Record<PolicyKind, string> = {
  terms: 'downpayment',
  privacy: 'data-deletion',
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface PolicyDialogProps {
  kind: PolicyKind;
  onClose: () => void;
}

export default function PolicyDialog({ kind, onClose }: PolicyDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.querySelector<HTMLButtonElement>('[data-policy-back]')?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    const body = bodyRef.current;
    const target = body?.querySelector<HTMLElement>(`#${START_SECTION[kind]}`);
    if (!body || !target) return;
    body.scrollTop += target.getBoundingClientRect().top - body.getBoundingClientRect().top - 8;
  }, [kind]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return createPortal(
    <div
      className="rl-policy-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div ref={dialogRef} className="rl-policy-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="rl-policy-head">
          <button type="button" className="rl-policy-back" data-policy-back onClick={onClose}>
            <i className="fas fa-arrow-left" aria-hidden="true" />
            <span>Back</span>
          </button>
          <h2 id={titleId} className="rl-policy-title">{TITLES[kind]}</h2>
        </div>
        <div ref={bodyRef} className="rl-policy-body">
          <PolicyPage embedded />
        </div>
        <div className="rl-policy-foot">
          <button type="button" className="rl-policy-back-wide" onClick={onClose}>
            <i className="fas fa-arrow-left" aria-hidden="true" />
            <span>Back to sign-up</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
