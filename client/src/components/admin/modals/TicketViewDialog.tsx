import { useEffect, useState } from 'react';
import { AdminViewDialog } from './AdminViewDialog';
import { api } from '../../../lib/api';
import { fmtDate, money } from '../../../lib/format';
import { stayPayment } from '../../../lib/stayPayment';
import '../../../styles/reservation-view.css';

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
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

const STATUS_TAG_TONE: Record<string, string> = {
  open: 'is-positive',
  in_progress: 'is-info',
  resolved: 'is-neutral',
  closed: 'is-neutral',
};

const EVENT_META: Record<string, { label: string; color: string }> = {
  filed: { label: 'Ticket Filed', color: '#0EA5E9' },
  taken: { label: 'Taken by Staff', color: '#0284C7' },
  in_progress: { label: 'Marked In Progress', color: '#F59E0B' },
  resolved: { label: 'Resolved', color: '#10B981' },
  closed: { label: 'Closed', color: '#64748B' },
  reopened: { label: 'Reopened by Guest', color: '#E11D48' },
  rated: { label: 'Guest Rated', color: '#8B5CF6' },
};

function formatManilaTimestamp(iso?: string | null): string {
  if (!iso) return 'Not recorded';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Not recorded';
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
  return 'Not assigned yet';
}

export function TicketViewDialog({ ticket, isLightMode, busy, onAction, onViewReceipt, onClose }: TicketViewDialogProps) {
  const [events, setEvents] = useState<any[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [linkedBooking, setLinkedBooking] = useState<any>(null);
  const [loadingBooking, setLoadingBooking] = useState(false);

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

  const statusTone = STATUS_TAG_TONE[ticket.status] || 'is-neutral';
  const isUrgent = ticket.priority === 'urgent';
  const bookingSummary = ticket.room_name || ticket.booking_code
    ? `${ticket.room_name || 'Booking'}${ticket.booking_code ? ` · ${ticket.booking_code}` : ''}`
    : 'No linked booking';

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

  const payment = linkedBooking ? stayPayment(linkedBooking) : null;
  const treeLineColor = isLightMode ? '#CBD5E1' : 'rgba(148, 163, 184, 0.35)';
  const cardSurface = isLightMode ? '#F8FAFC' : 'rgba(15, 23, 42, 0.55)';
  const cardBorder = isLightMode ? '#CBD5E1' : 'rgba(255, 255, 255, 0.16)';

  return (
    <AdminViewDialog
      titleId="rv-ticket-view-title"
      isLightMode={isLightMode}
      onClose={onClose}
      tags={
        <>
          <span className="rv-admin-view-tag is-info">{ticket.tracking_id}</span>
          <span className={`rv-admin-view-tag ${statusTone}`}>
            {STATUS_LABEL[ticket.status] || ticket.status}
          </span>
          <span className={`rv-admin-view-tag ${isUrgent ? 'is-negative' : 'is-neutral'}`}>
            {isUrgent ? 'URGENT' : 'Normal'}
          </span>
        </>
      }
      footer={
        <div className="rv-reservation-actions">
          {linkedBooking && (
            <button
              type="button"
              className="rv-reservation-action"
              onClick={() => onViewReceipt(linkedBooking)}
            >
              View receipt
            </button>
          )}
          {ticket.status === 'open' && (
            <button
              type="button"
              className="rv-reservation-action"
              disabled={busy}
              onClick={() => onAction(ticket, 'take')}
            >
              {busy ? 'Saving…' : 'Take this ticket'}
            </button>
          )}
          {ticket.status !== 'in_progress' && ticket.status !== 'closed' && (
            <button
              type="button"
              className="rv-reservation-action"
              disabled={busy}
              onClick={() => onAction(ticket, 'progress')}
            >
              Mark in progress
            </button>
          )}
          {ticket.status !== 'resolved' && ticket.status !== 'closed' && (
            <button
              type="button"
              className="rv-reservation-action"
              disabled={busy}
              onClick={() => onAction(ticket, 'resolve')}
            >
              Resolve
            </button>
          )}
          {ticket.status !== 'closed' && (
            <button
              type="button"
              className="rv-reservation-action"
              disabled={busy}
              onClick={() => onAction(ticket, 'close')}
            >
              Close ticket
            </button>
          )}
          <button type="button" className="rv-reservation-action" onClick={onClose}>
            Done
          </button>
        </div>
      }
    >
      <h2 id="rv-ticket-view-title" className="rv-admin-view-title">
        {ticket.subject || 'Guest Support Ticket'}
      </h2>
      <p className="rv-admin-view-text">
        {ticket.category || 'Support'} · {bookingSummary}
      </p>

      <section className="rv-admin-view-section" aria-labelledby="rv-ticket-guest">
        <h3 id="rv-ticket-guest">Guest Information</h3>
        <dl className="rv-admin-view-fields">
          <Field label="Guest Name" value={ticket.guest_name || 'Guest'} />
          <Field label="Email" value={ticket.guest_email || 'Not recorded'} />
          <Field label="Phone" value={ticket.guest_phone || 'Not recorded'} />
        </dl>
      </section>

      <section className="rv-admin-view-section" aria-labelledby="rv-ticket-issue">
        <h3 id="rv-ticket-issue">Trackable Ticket Form Details</h3>
        <dl className="rv-admin-view-fields">
          <Field label="Tracking ID" value={ticket.tracking_id || '—'} />
          <Field label="Status" value={STATUS_LABEL[ticket.status] || ticket.status || '—'} />
          <Field label="Priority" value={isUrgent ? 'Urgent' : 'Normal'} />
          <Field label="Category" value={ticket.category || '—'} />
          <Field label="Booking Code" value={ticket.booking_code || 'No booking'} />
          <Field label="Room / Unit" value={ticket.room_name || 'Not specified'} />
          <Field label="Handled By" value={formatHandlers(ticket)} />
          <Field label="Opened" value={formatManilaTimestamp(ticket.created_at)} />
          <Field label="Last Updated" value={formatManilaTimestamp(ticket.updated_at)} />
          {ticket.resolved_at && <Field label="Resolved At" value={formatManilaTimestamp(ticket.resolved_at)} />}
        </dl>
      </section>

      <section className="rv-admin-view-section" aria-labelledby="rv-ticket-details">
        <h3 id="rv-ticket-details">Submitted Issue / Message</h3>
        <div
          style={{
            padding: '12px 14px',
            borderRadius: 10,
            border: `1px solid ${cardBorder}`,
            background: cardSurface,
            whiteSpace: 'pre-wrap',
            lineHeight: 1.55,
            fontSize: '0.92rem',
          }}
        >
          {ticket.details || 'No additional details provided.'}
        </div>
      </section>

      <section className="rv-admin-view-section" aria-labelledby="rv-ticket-receipt">
        <h3 id="rv-ticket-receipt">Linked Booking &amp; Official Receipt</h3>
        {loadingBooking ? (
          <p className="rv-admin-view-text">Loading linked booking receipt…</p>
        ) : linkedBooking && payment ? (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 12,
              border: `1px solid ${cardBorder}`,
              background: cardSurface,
            }}
          >
            <dl className="rv-admin-view-fields" style={{ marginBottom: 12 }}>
              <Field label="Folio / Code" value={linkedBooking.booking_code || ticket.booking_code || '—'} />
              <Field label="Room" value={linkedBooking.rooms?.name || ticket.room_name || 'Room'} />
              <Field label="Stay Dates" value={`${fmtDate(linkedBooking.check_in)} → ${fmtDate(linkedBooking.check_out)}`} />
              <Field label="Total" value={money(payment.total)} />
              <Field label="Paid" value={money(payment.paid)} />
              <Field label="Balance" value={money(payment.balance)} />
              <Field label="Payment Method" value={linkedBooking.payment_method || 'Not recorded'} />
              <Field label="Booking Status" value={String(linkedBooking.status || 'pending').replace('_', ' ')} />
            </dl>
            <button
              type="button"
              onClick={() => onViewReceipt(linkedBooking)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 14px',
                borderRadius: 8,
                border: 'none',
                background: '#006699',
                color: '#FFFFFF',
                fontSize: '0.82rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <i className="fas fa-receipt" aria-hidden="true" />
              Open Official Guest Receipt
            </button>
          </div>
        ) : (
          <p className="rv-admin-view-text">
            {ticket.booking_code || ticket.reservation_id
              ? 'Linked reservation receipt could not be loaded.'
              : 'No booking is attached to this ticket.'}
          </p>
        )}
      </section>

      {(ticket.resolution_note || ticket.rating || ticket.feedback) && (
        <section className="rv-admin-view-section" aria-labelledby="rv-ticket-resolution">
          <h3 id="rv-ticket-resolution">Resolution &amp; Feedback</h3>
          <dl className="rv-admin-view-fields">
            {ticket.resolution_note && <Field label="Staff Reply" value={ticket.resolution_note} />}
            {ticket.rating && <Field label="Guest Rating" value={`${ticket.rating} / 5`} />}
            {ticket.feedback && <Field label="Guest Feedback" value={ticket.feedback} />}
          </dl>
        </section>
      )}

      <section className="rv-admin-view-section" aria-labelledby="rv-ticket-timeline">
        <h3 id="rv-ticket-timeline">Issue Trace Tree</h3>
        {loadingEvents ? (
          <p className="rv-admin-view-text">Loading trace tree…</p>
        ) : (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 12,
              border: `1px solid ${cardBorder}`,
              background: cardSurface,
            }}
          >
            {/* Root node */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <span
                aria-hidden="true"
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: '50%',
                  background: '#0EA5E9',
                  boxShadow: '0 0 0 3px rgba(14,165,233,0.2)',
                  flexShrink: 0,
                }}
              />
              <div style={{ fontSize: '0.86rem', fontWeight: 800 }}>
                {ticket.tracking_id} · {ticket.subject}
              </div>
            </div>

            {/* Vertical tree trunk & branches */}
            <div style={{ marginLeft: 5, borderLeft: `2px solid ${treeLineColor}`, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {traceNodes.map((ev, idx) => {
                const meta = EVENT_META[ev.action] || { label: ev.action, color: '#64748B' };
                const isLast = idx === traceNodes.length - 1;
                return (
                  <div key={ev.id || `${ev.action}-${idx}`} style={{ position: 'relative' }}>
                    {/* Horizontal branch connector */}
                    <span
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        left: -16,
                        top: 9,
                        width: 12,
                        height: 2,
                        background: treeLineColor,
                      }}
                    />
                    {/* Branch node dot */}
                    <span
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        left: -21,
                        top: 5,
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        background: meta.color,
                        boxShadow: isLast ? `0 0 0 3px ${meta.color}33` : 'none',
                      }}
                    />
                    <div
                      style={{
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: `1px solid ${isLast ? meta.color : cardBorder}`,
                        background: isLightMode ? '#FFFFFF' : 'rgba(15, 23, 42, 0.75)',
                        fontSize: '0.84rem',
                        lineHeight: 1.45,
                      }}
                    >
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                        <span
                          style={{
                            padding: '2px 8px',
                            borderRadius: 9999,
                            fontSize: '0.72rem',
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
                        <span style={{ opacity: 0.7, fontSize: '0.76rem', marginLeft: 'auto' }}>
                          {formatManilaTimestamp(ev.created_at)}
                        </span>
                      </div>
                      {ev.note && (
                        <div style={{ marginTop: 6, paddingLeft: 8, borderLeft: `2px solid ${meta.color}66`, opacity: 0.9 }}>
                          {ev.note}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Leaf current state node */}
              <div style={{ position: 'relative' }}>
                <span
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    left: -16,
                    top: 8,
                    width: 12,
                    height: 2,
                    background: treeLineColor,
                  }}
                />
                <div style={{ fontSize: '0.78rem', fontWeight: 700, opacity: 0.8 }}>
                  Current State: {STATUS_LABEL[ticket.status] || ticket.status}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
    </AdminViewDialog>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="rv-admin-view-field">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
