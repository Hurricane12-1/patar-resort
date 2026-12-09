import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../../lib/api';
import { fmtDate } from '../../../lib/format';
import {
  BOOKING_STAGE_CATEGORIES,
  classifyTicketBookingStage,
  type BookingStageKey,
} from '../../../lib/ticketBookingCategory';
import { toast } from '../../Toasts';
import '../../../styles/ticket-view-dialog.css';

export interface StaffCreateTicketDialogProps {
  isLightMode: boolean;
  onCreated: (ticket: any) => Promise<void> | void;
  onClose: () => void;
}

const CATEGORIES = [
  'Change my dates',
  'Change room or guests',
  'Cancellation or refund',
  'Payment question',
  'Problem during my stay',
  'Something else',
];

const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function StaffCreateTicketDialog({ isLightMode, onCreated, onClose }: StaffCreateTicketDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  const [bookings, setBookings] = useState<any[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<BookingStageKey | 'all'>('all');

  const [targetMode, setTargetMode] = useState<'booking' | 'other'>('booking');
  const [selectedBooking, setSelectedBooking] = useState<any | null>(null);

  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [priority, setPriority] = useState<'normal' | 'urgent'>('normal');
  const [subject, setSubject] = useState('');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const returnFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      returnFocusTo?.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const handle = window.setTimeout(() => {
      setLoadingBookings(true);
      api
        .ticketBookingCandidates(searchQuery)
        .then((rows) => {
          if (alive) setBookings(Array.isArray(rows) ? rows : []);
        })
        .catch(() => {
          if (alive) setBookings([]);
        })
        .finally(() => {
          if (alive) setLoadingBookings(false);
        });
    }, searchQuery.trim() ? 250 : 0);

    return () => {
      alive = false;
      window.clearTimeout(handle);
    };
  }, [searchQuery]);

  const classifiedBookings = useMemo(
    () =>
      bookings.map((b) => ({
        booking: b,
        stage: classifyTicketBookingStage(b),
      })),
    [bookings]
  );

  const stageCounts = useMemo(() => {
    const counts: Record<BookingStageKey, number> = {
      checked_in: 0,
      upcoming_checkin: 0,
      recent_checkout: 0,
      long_ago: 0,
      issue_cancelled: 0,
    };
    for (const item of classifiedBookings) {
      counts[item.stage.key] += 1;
    }
    return counts;
  }, [classifiedBookings]);

  const visibleBookings = useMemo(() => {
    if (stageFilter === 'all') return classifiedBookings;
    return classifiedBookings.filter((item) => item.stage.key === stageFilter);
  }, [classifiedBookings, stageFilter]);

  const pickBooking = (booking: any) => {
    setTargetMode('booking');
    setSelectedBooking(booking);
    setGuestName(String(booking.guest_name || ''));
    setGuestEmail(String(booking.email || booking.guest_email || ''));
    setGuestPhone(String(booking.phone || ''));
    setErrorMsg(null);
  };

  const pickOtherMode = () => {
    setTargetMode('other');
    setSelectedBooking(null);
    setGuestName('');
    setGuestEmail('');
    setGuestPhone('');
    setErrorMsg(null);
  };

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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (targetMode === 'booking' && !selectedBooking) {
      setErrorMsg('Please click a booking on the left panel, or switch to Walk-in / Others (No Booking).');
      return;
    }
    const trimmedSubject = subject.trim();
    const trimmedDetails = details.trim();
    if (trimmedSubject.length < 4) {
      setErrorMsg('Please give the ticket a clear title (at least 4 characters).');
      return;
    }
    if (trimmedDetails.length < 10) {
      setErrorMsg('Please describe the issue or request in at least 10 characters.');
      return;
    }
    if (targetMode === 'other' && !guestName.trim()) {
      setErrorMsg('Please enter the guest or caller name for this walk-in / general inquiry.');
      return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      const created = await api.staffCreateTicket({
        reservation_id: targetMode === 'booking' ? selectedBooking.id : null,
        booking_code: targetMode === 'booking' ? selectedBooking.booking_code : null,
        is_other: targetMode === 'other',
        guest_name: guestName.trim(),
        guest_email: guestEmail.trim(),
        guest_phone: guestPhone.trim(),
        room_name: targetMode === 'booking' ? selectedBooking.rooms?.name || '' : 'Others / On-the-spot Inquiry',
        category,
        priority,
        subject: trimmedSubject,
        details: trimmedDetails,
      });
      toast(`Ticket ${created?.tracking_id || ''} created`);
      await onCreated(created);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not create the ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedStage = selectedBooking ? classifyTicketBookingStage(selectedBooking) : null;

  return createPortal(
    <div className="rv-ticket-layer">
      <button type="button" tabIndex={-1} aria-hidden="true" onClick={onClose} className="rv-ticket-backdrop" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rv-create-ticket-title"
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className={`rv-ticket-dialog ${isLightMode ? 'is-light' : 'is-dark'}`}
      >
        <header className="rv-ticket-header">
          <div style={{ minWidth: 0 }}>
            <div className="rv-ticket-eyebrow">
              <span className="rv-ticket-code-pill">ON-THE-SPOT TICKET</span>
              <span className={`rv-ticket-priority-pill ${priority === 'urgent' ? 'is-urgent' : 'is-normal'}`}>
                {priority === 'urgent' ? 'Urgent' : 'Normal Priority'}
              </span>
            </div>
            <h2 id="rv-create-ticket-title" className="rv-ticket-title">
              Create Guest Support Ticket
            </h2>
            <p className="rv-ticket-subtitle">
              Select any color-coded reservation on the left or file a general walk-in inquiry.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rv-ticket-close">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
          <div className="rv-ticket-body">
            {/* LEFT COLUMN: COLOR-CODED RESERVATION PICKER PANEL */}
            <div className="rv-ticket-col">
              <section className="rv-ticket-panel" aria-labelledby="rv-booking-picker-heading">
                <h3 id="rv-booking-picker-heading" className="rv-ticket-panel-title">
                  <span>1. Select Reservation (On the Spot)</span>
                  <button
                    type="button"
                    onClick={pickOtherMode}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 9999,
                      border: targetMode === 'other' ? '1px solid #0284C7' : '1px solid #CBD5E1',
                      background: targetMode === 'other' ? '#0284C7' : 'transparent',
                      color: targetMode === 'other' ? '#FFFFFF' : 'inherit',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      textTransform: 'none',
                      letterSpacing: 'normal',
                    }}
                  >
                    + Walk-in / Others (No Booking)
                  </button>
                </h3>

                {/* COLOR LEGEND & CATEGORY FILTER */}
                <div style={{ marginBottom: 10 }}>
                  <div style={{ fontSize: '0.7rem', fontWeight: 700, opacity: 0.72, marginBottom: 6 }}>
                    Color Legend (Click a stage to filter):
                  </div>
                  <div className="rv-ticket-legend" role="group" aria-label="Reservation status color legend">
                    <button
                      type="button"
                      className={`rv-ticket-legend-pill ${stageFilter === 'all' ? 'is-active' : ''}`}
                      onClick={() => setStageFilter('all')}
                    >
                      All ({bookings.length})
                    </button>
                    {BOOKING_STAGE_CATEGORIES.map((cat) => (
                      <button
                        key={cat.key}
                        type="button"
                        className={`rv-ticket-legend-pill ${stageFilter === cat.key ? 'is-active' : ''}`}
                        onClick={() => setStageFilter(stageFilter === cat.key ? 'all' : cat.key)}
                        title={cat.legendText}
                      >
                        <span
                          aria-hidden="true"
                          style={{
                            width: 9,
                            height: 9,
                            borderRadius: '50%',
                            background: cat.accentColor,
                            flexShrink: 0,
                          }}
                        />
                        <span>{cat.label}</span>
                        <span style={{ opacity: 0.72 }}>({stageCounts[cat.key]})</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* SEARCH INPUT */}
                <input
                  type="search"
                  className="rv-ticket-field-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search booking code (RV-...), guest name, phone..."
                  style={{ marginBottom: 10 }}
                />

                {/* CLICKABLE STAY LIST */}
                {loadingBookings ? (
                  <p style={{ margin: '10px 0 0', fontSize: '0.82rem', opacity: 0.72 }}>Loading reservations…</p>
                ) : visibleBookings.length === 0 ? (
                  <p style={{ margin: '10px 0 0', fontSize: '0.82rem', opacity: 0.72 }}>
                    No matching bookings in this stage. Try another filter or select Walk-in / Others.
                  </p>
                ) : (
                  <div className="rv-ticket-picker-list" role="listbox" aria-label="Reservations">
                    {visibleBookings.map(({ booking, stage }) => {
                      const isSelected = targetMode === 'booking' && selectedBooking?.id === booking.id;
                      return (
                        <button
                          key={booking.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => pickBooking(booking)}
                          className={`rv-ticket-pick-card ${isSelected ? 'is-selected' : ''}`}
                          style={{ borderLeft: `4px solid ${stage.accentColor}` }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                              <span
                                aria-hidden="true"
                                style={{
                                  width: 8,
                                  height: 8,
                                  borderRadius: '50%',
                                  background: stage.accentColor,
                                  flexShrink: 0,
                                }}
                              />
                              <b style={{ fontSize: '0.86rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {booking.guest_name || 'Guest'}
                              </b>
                            </div>
                            <span
                              style={{
                                padding: '2px 8px',
                                borderRadius: 9999,
                                fontSize: '0.68rem',
                                fontWeight: 800,
                                background: isLightMode ? stage.badgeBg : stage.darkBadgeBg,
                                color: isLightMode ? stage.badgeText : stage.darkBadgeText,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {stage.label}
                            </span>
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4, fontSize: '0.75rem', opacity: 0.78 }}>
                            <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, monospace', fontWeight: 700 }}>
                              {booking.booking_code || `RV-${String(booking.id).slice(0, 8)}`}
                            </span>
                            <span>·</span>
                            <span>{booking.rooms?.name || 'Room'}</span>
                            <span>·</span>
                            <span>
                              {fmtDate(booking.check_in)} → {fmtDate(booking.check_out)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>

            {/* RIGHT COLUMN: TICKET FORM */}
            <div className="rv-ticket-col">
              <section className="rv-ticket-panel" aria-labelledby="rv-create-form-heading">
                <h3 id="rv-create-form-heading" className="rv-ticket-panel-title">
                  <span>2. Ticket Details</span>
                </h3>

                {/* TARGET BANNER */}
                {targetMode === 'other' ? (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 9,
                      border: '1px solid rgba(2,132,199,0.35)',
                      background: isLightMode ? '#F0F9FF' : 'rgba(14,165,233,0.12)',
                      fontSize: '0.79rem',
                      marginBottom: 12,
                    }}
                  >
                    <b>Walk-in / Others Inquiry</b> — assigns an experimental <code>OTH-YYYY-XXXXXX</code> tracking ID.
                  </div>
                ) : selectedBooking && selectedStage ? (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 9,
                      border: `1px solid ${selectedStage.accentColor}66`,
                      borderLeft: `4px solid ${selectedStage.accentColor}`,
                      background: isLightMode ? selectedStage.badgeBg : selectedStage.darkBadgeBg,
                      color: isLightMode ? selectedStage.badgeText : selectedStage.darkBadgeText,
                      fontSize: '0.8rem',
                      marginBottom: 12,
                    }}
                  >
                    <div style={{ fontWeight: 800 }}>
                      {selectedBooking.guest_name} · {selectedBooking.booking_code || 'Booking'}
                    </div>
                    <div style={{ fontSize: '0.74rem', marginTop: 2 }}>
                      {selectedStage.label} · {selectedBooking.rooms?.name || 'Room'} ({fmtDate(selectedBooking.check_in)} → {fmtDate(selectedBooking.check_out)})
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 9,
                      border: `1px dashed ${isLightMode ? '#CBD5E1' : 'rgba(148,163,184,0.35)'}`,
                      fontSize: '0.79rem',
                      opacity: 0.78,
                      marginBottom: 12,
                    }}
                  >
                    Click any color-coded booking from the list, or choose <b>Walk-in / Others</b>.
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                  <label className="rv-ticket-field-label">
                    Guest Name {targetMode === 'other' ? '*' : ''}
                    <input
                      type="text"
                      className="rv-ticket-field-input"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder="Guest full name"
                    />
                  </label>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <label className="rv-ticket-field-label">
                      Phone
                      <input
                        type="text"
                        className="rv-ticket-field-input"
                        value={guestPhone}
                        onChange={(e) => setGuestPhone(e.target.value)}
                        placeholder="09XXXXXXXXX"
                      />
                    </label>
                    <label className="rv-ticket-field-label">
                      Email
                      <input
                        type="email"
                        className="rv-ticket-field-input"
                        value={guestEmail}
                        onChange={(e) => setGuestEmail(e.target.value)}
                        placeholder="guest@email.com"
                      />
                    </label>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <label className="rv-ticket-field-label">
                      Category
                      <select
                        className="rv-ticket-field-select"
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="rv-ticket-field-label">
                      Priority
                      <select
                        className="rv-ticket-field-select"
                        value={priority}
                        onChange={(e) => setPriority(e.target.value as 'normal' | 'urgent')}
                      >
                        <option value="normal">Normal</option>
                        <option value="urgent">Urgent</option>
                      </select>
                    </label>
                  </div>

                  <label className="rv-ticket-field-label">
                    Subject *
                    <input
                      type="text"
                      className="rv-ticket-field-input"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Short ticket summary (4–80 chars)"
                      maxLength={80}
                    />
                  </label>

                  <label className="rv-ticket-field-label">
                    Details *
                    <textarea
                      className="rv-ticket-textarea"
                      value={details}
                      onChange={(e) => setDetails(e.target.value)}
                      placeholder="Explain the request or on-the-spot issue (10–800 chars)"
                      maxLength={800}
                    />
                  </label>

                  {errorMsg && (
                    <p role="alert" style={{ margin: 0, fontSize: '0.78rem', fontWeight: 700, color: '#DC2626' }}>
                      {errorMsg}
                    </p>
                  )}
                </div>
              </section>
            </div>
          </div>

          <footer className="rv-ticket-footer">
            <span style={{ fontSize: '0.76rem', opacity: 0.72 }}>
              Created tickets immediately appear in Ticket Ledger &amp; increment the badge count.
            </span>
            <div className="rv-ticket-btn-group">
              <button type="button" className="rv-ticket-btn rv-ticket-btn-outline" onClick={onClose} disabled={submitting}>
                Cancel
              </button>
              <button type="submit" className="rv-ticket-btn rv-ticket-btn-primary" disabled={submitting}>
                {submitting ? 'Creating…' : 'Create Ticket'}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>,
    document.body
  );
}
