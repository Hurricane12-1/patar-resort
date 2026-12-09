import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../../lib/api';
import { fmtDate, money } from '../../../lib/format';
import { stayPayment } from '../../../lib/stayPayment';
import '../../../styles/ticket-view-dialog.css';

export type TicketAction = 'take' | 'progress' | 'resolve' | 'close';

export interface TicketViewDialogProps {
  ticket: any;
  isLightMode: boolean;
  busy: boolean;
  onAction: (ticket: any, action: TicketAction) => Promise<void> | void;
  onViewReceipt: (booking: any) => void;
  onClose: () => void;
}

const STATUS_LABEL: Record<string, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

const EVENT_META: Record<string, { label: string; color: string }> = {
  filed: { label: 'Filed', color: '#0284C7' },
  taken: { label: 'Assigned', color: '#0EA5E9' },
  in_progress: { label: 'In Progress', color: '#D97706' },
  resolved: { label: 'Resolved', color: '#059669' },
  closed: { label: 'Closed', color: '#64748B' },
  reopened: { label: 'Reopened', color: '#E11D48' },
  rated: { label: 'Rated', color: '#7C3AED' },
};

const FOCUSABLE = 'button:not([disabled]), a[href], select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function formatManilaTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatHandlers(ticket: any): string {
  const handlers: { name: string; employee_id: string | null }[] = ticket?.handlers || [];
  if (handlers.length) {
    return handlers.map((h) => (h.employee_id ? `${h.name} (${h.employee_id})` : h.name)).join(', ');
  }
  if (ticket?.assigned_name) {
    return ticket.assigned_employee_id
      ? `${ticket.assigned_name} (${ticket.assigned_employee_id})`
      : ticket.assigned_name;
  }
  return 'Unassigned';
}

function getInitials(name?: string | null): string {
  return String(name || 'G')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'G';
}

export function TicketViewDialog({ ticket, isLightMode, busy, onAction, onViewReceipt, onClose }: TicketViewDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [events, setEvents] = useState<any[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [linkedBooking, setLinkedBooking] = useState<any>(null);
  const [loadingBooking, setLoadingBooking] = useState(false);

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

  useEffect(() => {
    let alive = true;
    setLoadingEvents(true);
    api.ticketEvents(ticket.id)
      .then((rows) => {
        if (alive) setEvents(rows);
      })
      .catch(() => {
        if (alive) setEvents([]);
      })
      .finally(() => {
        if (alive) setLoadingEvents(false);
      });
    return () => {
      alive = false;
    };
  }, [ticket.id, ticket.updated_at, ticket.status]);

  useEffect(() => {
    let alive = true;
    if (!ticket.reservation_id && !ticket.booking_code) {
      setLinkedBooking(null);
      setLoadingBooking(false);
      return;
    }
    setLoadingBooking(true);
    api.reservationForTicket(ticket)
      .then((booking) => {
        if (alive) setLinkedBooking(booking);
      })
      .catch(() => {
        if (alive) setLinkedBooking(null);
      })
      .finally(() => {
        if (alive) setLoadingBooking(false);
      });
    return () => {
      alive = false;
    };
  }, [ticket.id, ticket.reservation_id, ticket.booking_code]);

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

  const isUrgent = ticket.priority === 'urgent';
  const statusKey = String(ticket.status || 'open');
  const statusLabel = STATUS_LABEL[statusKey] || statusKey;
  const payment = linkedBooking ? stayPayment(linkedBooking) : null;
  const treeLineColor = isLightMode ? '#CBD5E1' : 'rgba(148, 163, 184, 0.32)';

  const traceNodes = events.length > 0
    ? events
    : [
        {
          id: `root-${ticket.id}`,
          action: 'filed',
          actor_name: ticket.guest_name || 'Guest',
          actor_employee_id: null,
          created_at: ticket.created_at,
          note: ticket.subject,
        },
        ...(ticket.status && ticket.status !== 'open'
          ? [
              {
                id: `state-${ticket.id}`,
                action: ticket.status,
                actor_name: ticket.assigned_name || 'Staff',
                actor_employee_id: ticket.assigned_employee_id || null,
                created_at: ticket.updated_at || ticket.created_at,
                note: ticket.resolution_note || null,
              },
            ]
          : []),
      ];

  return createPortal(
    <div className="rv-ticket-layer">
      <button type="button" tabIndex={-1} aria-hidden="true" onClick={onClose} className="rv-ticket-backdrop" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rv-ticket-view-title"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className={`rv-ticket-dialog ${isLightMode ? 'is-light' : 'is-dark'}`}
      >
        {/* CORPORATE HEADER */}
        <header className="rv-ticket-header">
          <div style={{ minWidth: 0 }}>
            <div className="rv-ticket-eyebrow">
              <span className="rv-ticket-code-pill">{ticket.tracking_id}</span>
              <span className={`rv-ticket-status-pill is-${statusKey}`}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor' }} />
                {statusLabel}
              </span>
              <span className={`rv-ticket-priority-pill ${isUrgent ? 'is-urgent' : 'is-normal'}`}>
                {isUrgent ? 'Urgent' : 'Normal Priority'}
              </span>
            </div>
            <h2 id="rv-ticket-view-title" className="rv-ticket-title">
              {ticket.subject || 'Guest Support Ticket'}
            </h2>
            <p className="rv-ticket-subtitle">
              <span>{ticket.category || 'General Support'}</span>
              <span>·</span>
              <span>Opened {formatManilaTimestamp(ticket.created_at)}</span>
              {ticket.updated_at && ticket.updated_at !== ticket.created_at && (
                <>
                  <span>·</span>
                  <span>Updated {formatManilaTimestamp(ticket.updated_at)}</span>
                </>
              )}
            </p>
          </div>

          <button type="button" onClick={onClose} aria-label="Close" className="rv-ticket-close">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>

        {/* TWO-COLUMN CORPORATE WORKSPACE BODY */}
        <div className="rv-ticket-body">
          {/* LEFT COLUMN: ISSUE NARRATIVE & TRACE TREE */}
          <div className="rv-ticket-col">
            <section className="rv-ticket-panel" aria-labelledby="rv-ticket-details-heading">
              <h3 id="rv-ticket-details-heading" className="rv-ticket-panel-title">
                <span>Submitted Issue</span>
                <span style={{ fontWeight: 600, textTransform: 'none', letterSpacing: 'normal' }}>
                  {ticket.room_name || 'General Inquiry'}
                </span>
              </h3>
              <div className={`rv-ticket-message-box ${isUrgent ? 'is-urgent' : ''}`}>
                {ticket.details || 'No additional details provided.'}
              </div>
            </section>

            {(ticket.resolution_note || ticket.rating || ticket.feedback) && (
              <section className="rv-ticket-panel" aria-labelledby="rv-ticket-resolution-heading">
                <h3 id="rv-ticket-resolution-heading" className="rv-ticket-panel-title">
                  <span>Resolution &amp; Guest Feedback</span>
                  {ticket.rating && (
                    <span style={{ color: '#D97706', fontWeight: 800 }}>
                      ★ {ticket.rating} / 5
                    </span>
                  )}
                </h3>
                <dl className="rv-ticket-kv-list">
                  {ticket.resolution_note && (
                    <div className="rv-ticket-kv-row">
                      <dt>Staff Reply</dt>
                      <dd>{ticket.resolution_note}</dd>
                    </div>
                  )}
                  {ticket.feedback && (
                    <div className="rv-ticket-kv-row">
                      <dt>Guest Feedback</dt>
                      <dd>{ticket.feedback}</dd>
                    </div>
                  )}
                </dl>
              </section>
            )}

            <section className="rv-ticket-panel" aria-labelledby="rv-ticket-trace-heading">
              <h3 id="rv-ticket-trace-heading" className="rv-ticket-panel-title">
                <span>Issue Trace Tree</span>
                <span style={{ fontWeight: 600, textTransform: 'none', letterSpacing: 'normal' }}>
                  {traceNodes.length} {traceNodes.length === 1 ? 'event' : 'events'}
                </span>
              </h3>

              {loadingEvents ? (
                <p style={{ margin: 0, fontSize: '0.84rem', opacity: 0.72 }}>Loading trace tree…</p>
              ) : (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                    <span
                      aria-hidden="true"
                      style={{
                        width: 11,
                        height: 11,
                        borderRadius: '50%',
                        background: '#0284C7',
                        boxShadow: '0 0 0 3px rgba(2,132,199,0.18)',
                        flexShrink: 0,
                      }}
                    />
                    <span style={{ fontSize: '0.82rem', fontWeight: 800 }}>
                      Case Root · {ticket.tracking_id}
                    </span>
                  </div>

                  <div
                    style={{
                      marginLeft: 4.5,
                      borderLeft: `2px solid ${treeLineColor}`,
                      paddingLeft: 16,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    {traceNodes.map((ev, idx) => {
                      const meta = EVENT_META[ev.action] || { label: ev.action, color: '#64748B' };
                      const isLast = idx === traceNodes.length - 1;
                      return (
                        <div key={ev.id || `${ev.action}-${idx}`} style={{ position: 'relative' }}>
                          <span
                            aria-hidden="true"
                            style={{
                              position: 'absolute',
                              left: -16,
                              top: 11,
                              width: 12,
                              height: 2,
                              background: treeLineColor,
                            }}
                          />
                          <span
                            aria-hidden="true"
                            style={{
                              position: 'absolute',
                              left: -21,
                              top: 7,
                              width: 10,
                              height: 10,
                              borderRadius: '50%',
                              background: meta.color,
                              boxShadow: isLast ? `0 0 0 3px ${meta.color}33` : 'none',
                            }}
                          />
                          <div
                            style={{
                              padding: '9px 12px',
                              borderRadius: 9,
                              border: `1px solid ${isLast ? `${meta.color}66` : (isLightMode ? '#E2E8F0' : 'rgba(148,163,184,0.14)')}`,
                              background: isLightMode ? '#F8FAFC' : 'rgba(2, 6, 23, 0.45)',
                              fontSize: '0.81rem',
                              lineHeight: 1.45,
                            }}
                          >
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                              <span
                                style={{
                                  padding: '2px 8px',
                                  borderRadius: 6,
                                  fontSize: '0.7rem',
                                  fontWeight: 800,
                                  color: '#FFFFFF',
                                  background: meta.color,
                                }}
                              >
                                {meta.label}
                              </span>
                              <span style={{ fontWeight: 700 }}>
                                {ev.actor_name || 'System'}
                                {ev.actor_employee_id ? ` · ${ev.actor_employee_id}` : ''}
                              </span>
                              <span style={{ opacity: 0.65, fontSize: '0.74rem', marginLeft: 'auto' }}>
                                {formatManilaTimestamp(ev.created_at)}
                              </span>
                            </div>
                            {ev.note && (
                              <div
                                style={{
                                  marginTop: 6,
                                  paddingLeft: 8,
                                  borderLeft: `2px solid ${meta.color}66`,
                                  opacity: 0.88,
                                }}
                              >
                                {ev.note}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    <div style={{ position: 'relative', paddingTop: 2 }}>
                      <span
                        aria-hidden="true"
                        style={{
                          position: 'absolute',
                          left: -16,
                          top: 10,
                          width: 12,
                          height: 2,
                          background: treeLineColor,
                        }}
                      />
                      <span style={{ fontSize: '0.76rem', fontWeight: 700, opacity: 0.72 }}>
                        Current State: {statusLabel}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* RIGHT SIDEBAR: REQUESTER, CASE PROPERTIES, & LINKED RECEIPT */}
          <div className="rv-ticket-col">
            <section className="rv-ticket-panel" aria-labelledby="rv-ticket-guest-heading">
              <h3 id="rv-ticket-guest-heading" className="rv-ticket-panel-title">
                <span>Requester</span>
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                <div
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: '50%',
                    background: isLightMode ? '#E0F2FE' : 'rgba(14,165,233,0.18)',
                    color: isLightMode ? '#0369A1' : '#7DD3FC',
                    fontWeight: 800,
                    fontSize: '0.84rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {getInitials(ticket.guest_name)}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: '0.94rem' }}>{ticket.guest_name || 'Guest'}</div>
                  <div style={{ fontSize: '0.78rem', opacity: 0.75, wordBreak: 'break-all' }}>
                    {ticket.guest_email || 'No email recorded'}
                  </div>
                </div>
              </div>
              <dl className="rv-ticket-kv-list">
                <div className="rv-ticket-kv-row">
                  <dt>Phone</dt>
                  <dd>{ticket.guest_phone || 'Not recorded'}</dd>
                </div>
              </dl>
            </section>

            <section className="rv-ticket-panel" aria-labelledby="rv-ticket-meta-heading">
              <h3 id="rv-ticket-meta-heading" className="rv-ticket-panel-title">
                <span>Case Properties</span>
              </h3>
              <dl className="rv-ticket-kv-list">
                <div className="rv-ticket-kv-row">
                  <dt>Assigned Staff</dt>
                  <dd>{formatHandlers(ticket)}</dd>
                </div>
                <div className="rv-ticket-kv-row">
                  <dt>Category</dt>
                  <dd>{ticket.category || '—'}</dd>
                </div>
                <div className="rv-ticket-kv-row">
                  <dt>Booking Code</dt>
                  <dd style={{ fontFamily: 'ui-monospace, SFMono-Regular, monospace' }}>
                    {ticket.booking_code || 'None (Others)'}
                  </dd>
                </div>
                <div className="rv-ticket-kv-row">
                  <dt>Unit / Scope</dt>
                  <dd>{ticket.room_name || 'Not specified'}</dd>
                </div>
                {ticket.resolved_at && (
                  <div className="rv-ticket-kv-row">
                    <dt>Resolved At</dt>
                    <dd>{formatManilaTimestamp(ticket.resolved_at)}</dd>
                  </div>
                )}
              </dl>
            </section>

            <section className="rv-ticket-panel" aria-labelledby="rv-ticket-receipt-heading">
              <h3 id="rv-ticket-receipt-heading" className="rv-ticket-panel-title">
                <span>Booking &amp; Receipt</span>
              </h3>
              {loadingBooking ? (
                <p style={{ margin: 0, fontSize: '0.82rem', opacity: 0.72 }}>Loading linked receipt…</p>
              ) : linkedBooking && payment ? (
                <>
                  <dl className="rv-ticket-kv-list" style={{ marginBottom: 14 }}>
                    <div className="rv-ticket-kv-row">
                      <dt>Stay Dates</dt>
                      <dd>{fmtDate(linkedBooking.check_in)} → {fmtDate(linkedBooking.check_out)}</dd>
                    </div>
                    <div className="rv-ticket-kv-row">
                      <dt>Total Amount</dt>
                      <dd>{money(payment.total)}</dd>
                    </div>
                    <div className="rv-ticket-kv-row">
                      <dt>Paid / Balance</dt>
                      <dd>
                        {money(payment.paid)} / {money(payment.balance)}
                      </dd>
                    </div>
                    <div className="rv-ticket-kv-row">
                      <dt>Method</dt>
                      <dd>{linkedBooking.payment_method || 'Not recorded'}</dd>
                    </div>
                    <div className="rv-ticket-kv-row">
                      <dt>Booking Status</dt>
                      <dd style={{ textTransform: 'capitalize' }}>
                        {String(linkedBooking.status || 'pending').replace('_', ' ')}
                      </dd>
                    </div>
                  </dl>
                  <button
                    type="button"
                    onClick={() => onViewReceipt(linkedBooking)}
                    className="rv-ticket-btn rv-ticket-btn-primary"
                    style={{ width: '100%' }}
                  >
                    <i className="fas fa-receipt" aria-hidden="true" />
                    View Official Receipt
                  </button>
                </>
              ) : (
                <p style={{ margin: 0, fontSize: '0.82rem', opacity: 0.72 }}>
                  {ticket.booking_code || ticket.reservation_id
                    ? 'Linked booking receipt could not be loaded.'
                    : 'General / Others inquiry — no booking folio attached.'}
                </p>
              )}
            </section>
          </div>
        </div>

        {/* CORPORATE ACTION FOOTER */}
        <footer className="rv-ticket-footer">
          <div className="rv-ticket-btn-group">
            {ticket.status === 'open' && (
              <button
                type="button"
                className="rv-ticket-btn rv-ticket-btn-primary"
                disabled={busy}
                onClick={() => onAction(ticket, 'take')}
              >
                {busy ? 'Saving…' : 'Take Ticket'}
              </button>
            )}
            {ticket.status !== 'in_progress' && ticket.status !== 'closed' && (
              <button
                type="button"
                className="rv-ticket-btn rv-ticket-btn-outline"
                disabled={busy}
                onClick={() => onAction(ticket, 'progress')}
              >
                Mark In Progress
              </button>
            )}
            {ticket.status !== 'resolved' && ticket.status !== 'closed' && (
              <button
                type="button"
                className="rv-ticket-btn rv-ticket-btn-success"
                disabled={busy}
                onClick={() => onAction(ticket, 'resolve')}
              >
                Resolve Case
              </button>
            )}
            {ticket.status !== 'closed' && (
              <button
                type="button"
                className="rv-ticket-btn rv-ticket-btn-outline"
                disabled={busy}
                onClick={() => onAction(ticket, 'close')}
              >
                Close Ticket
              </button>
            )}
          </div>

          <button type="button" className="rv-ticket-btn rv-ticket-btn-outline" onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>,
    document.body
  );
}
