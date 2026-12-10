import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { api } from '../lib/api';
import { toast } from './Toasts';
import { chevronSelectStyle } from '../lib/selectChevron';
import { TicketViewDialog } from './admin/modals/TicketViewDialog';
import { GuestFolioReceiptModal } from './admin/modals/GuestFolioReceiptModal';
import { StaffCreateTicketDialog } from './admin/modals/StaffCreateTicketDialog';
import { countOpenTickets, paginateTickets, TICKET_LEDGER_PAGE_SIZE } from '../lib/ticketCounts';

interface StaffTicketsListProps {
  isLightMode: boolean;
  themeBg: string;
  themeText: string;
  themeMuted: string;
  themeBorder: string;
  onOpenTicketsCountChange?: (count: number) => void;
}

type TicketAction = 'take' | 'progress' | 'resolve' | 'close';
type SortKey = 'newest' | 'oldest' | 'updated' | 'urgent';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

const CATEGORY_OPTIONS = [
  'Change my dates',
  'Change room or guests',
  'Cancellation or refund',
  'Payment question',
  'Problem during my stay',
  'Something else',
];

const PRIORITY_OPTIONS = [
  { value: '', label: 'All priorities' },
  { value: 'urgent', label: 'Urgent' },
  { value: 'normal', label: 'Normal' },
];

const HANDLER_OPTIONS = [
  { value: '', label: 'Anyone' },
  { value: 'unassigned', label: 'Not taken yet' },
  { value: 'assigned', label: 'Taken by staff' },
];

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'updated', label: 'Recently updated' },
  { value: 'urgent', label: 'Urgent first' },
];

const STATUS_LABEL: Record<string, string> = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

const STATUS_TONE: Record<string, { bg: string; color: string }> = {
  open: { bg: 'rgba(16,185,129,0.15)', color: '#047857' },
  in_progress: { bg: 'rgba(14,165,233,0.15)', color: '#0369A1' },
  resolved: { bg: 'rgba(99,102,241,0.15)', color: '#4338CA' },
  closed: { bg: 'rgba(148,163,184,0.2)', color: '#475569' },
};

const COLUMN_COUNT = 10;

function formatWhen(iso?: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function handlersText(ticket: any): string {
  const handlers: { name: string; employee_id: string | null }[] = ticket.handlers || [];
  if (handlers.length) return handlers.map((h) => (h.employee_id ? `${h.name} · ${h.employee_id}` : h.name)).join(', ');
  if (ticket.assigned_name) return ticket.assigned_employee_id ? `${ticket.assigned_name} · ${ticket.assigned_employee_id}` : ticket.assigned_name;
  return 'Not yet';
}

function timeOf(iso?: string | null): number {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : 0;
}

export default function StaffTicketsList({
  isLightMode,
  themeBg,
  themeText,
  themeMuted,
  themeBorder,
  onOpenTicketsCountChange,
}: StaffTicketsListProps) {
  const [tickets, setTickets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [pendingCloseTicketId, setPendingCloseTicketId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [receiptBooking, setReceiptBooking] = useState<any>(null);

  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [handlerFilter, setHandlerFilter] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('newest');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setTickets(await api.allTickets());
    } catch (err: any) {
      setLoadError(err?.message || 'Could not load the tickets.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(
    () =>
      tickets.reduce<Record<string, number>>((acc, t) => {
        acc[t.status] = (acc[t.status] || 0) + 1;
        return acc;
      }, {}),
    [tickets]
  );

  useEffect(() => {
    if (!loading && !loadError && onOpenTicketsCountChange) {
      onOpenTicketsCountChange(countOpenTickets(tickets));
    }
  }, [tickets, loading, loadError, onOpenTicketsCountChange]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const rows = tickets.filter((t) => {
      if (statusFilter && t.status !== statusFilter) return false;
      if (categoryFilter && t.category !== categoryFilter) return false;
      if (priorityFilter && (t.priority || 'normal') !== priorityFilter) return false;
      const taken = Boolean(t.assigned_to || t.assigned_name || (t.handlers || []).length);
      if (handlerFilter === 'unassigned' && taken) return false;
      if (handlerFilter === 'assigned' && !taken) return false;
      if (!needle) return true;
      return [t.tracking_id, t.guest_name, t.guest_email, t.guest_phone, t.booking_code, t.room_name, t.subject, t.details]
        .some((v) => String(v || '').toLowerCase().includes(needle));
    });
    return rows.sort((a, b) => {
      if (sortKey === 'oldest') return timeOf(a.created_at) - timeOf(b.created_at);
      if (sortKey === 'updated') return timeOf(b.updated_at || b.created_at) - timeOf(a.updated_at || a.created_at);
      if (sortKey === 'urgent') {
        const rank = (t: any) => (t.priority === 'urgent' ? 0 : 1);
        return rank(a) - rank(b) || timeOf(b.created_at) - timeOf(a.created_at);
      }
      return timeOf(b.created_at) - timeOf(a.created_at);
    });
  }, [tickets, statusFilter, categoryFilter, priorityFilter, handlerFilter, sortKey, search]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, categoryFilter, priorityFilter, handlerFilter, sortKey, search]);

  const paged = useMemo(
    () => paginateTickets(visible, page, TICKET_LEDGER_PAGE_SIZE),
    [visible, page]
  );

  const selectedTicket = useMemo(
    () => (selectedTicketId ? tickets.find((t) => String(t.id) === String(selectedTicketId)) || null : null),
    [tickets, selectedTicketId]
  );

  const filtersActive = Boolean(statusFilter || categoryFilter || priorityFilter || handlerFilter || search.trim());

  const clearFilters = () => {
    setStatusFilter('');
    setCategoryFilter('');
    setPriorityFilter('');
    setHandlerFilter('');
    setSearch('');
  };

  const runAction = async (ticket: any, action: TicketAction, providedNote?: string) => {
    let note = typeof providedNote === 'string' ? providedNote.trim() : '';
    if (action === 'resolve' && !note) {
      const answer = window.prompt(`Reply to the guest for ${ticket.tracking_id} (optional):`, '');
      if (answer === null) return;
      note = answer.trim();
    }
    setBusyId(ticket.id);
    try {
      await api.updateTicket(ticket.id, { action, note });
      toast(`${ticket.tracking_id} updated`);
      await load();
    } catch (err: any) {
      toast(err?.message || `Could not update ${ticket.tracking_id}`, true);
    } finally {
      setBusyId(null);
    }
  };

  const fieldBg = isLightMode ? '#FFFFFF' : '#1E293B';
  const selectStyle: CSSProperties = {
    padding: '6px 26px 6px 9px',
    borderRadius: 8,
    border: `1px solid ${themeBorder}`,
    backgroundColor: fieldBg,
    color: themeText,
    fontSize: '.76rem',
    fontWeight: 600,
    cursor: 'pointer',
    minWidth: 112,
    ...chevronSelectStyle(isLightMode ? '#006699' : '#38BDF8'),
  };
  const labelStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: '.66rem', fontWeight: 700, color: themeMuted, textTransform: 'uppercase', letterSpacing: '.04em' };
  const cell: CSSProperties = { padding: '8px 7px', borderBottom: `1px solid ${themeBorder}`, verticalAlign: 'top', fontSize: '.74rem', lineHeight: 1.35 };
  const head: CSSProperties = { padding: '8px 7px', textAlign: 'left', color: themeMuted, fontWeight: 700, fontSize: '.65rem', letterSpacing: '.04em', textTransform: 'uppercase', whiteSpace: 'normal', borderBottom: `1px solid ${themeBorder}`, background: isLightMode ? '#F1F5F9' : 'rgba(30,41,59,0.9)' };
  const sub: CSSProperties = { display: 'block', color: themeMuted, marginTop: 2, fontSize: '.7rem' };

  return (
    <section aria-labelledby="staff-tickets-title" style={{ marginBottom: 20, border: `1px solid ${themeBorder}`, borderRadius: 14, padding: 16, background: themeBg }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <div>
          <h3 id="staff-tickets-title" style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: themeText }}>
            Guest tickets
          </h3>
          <p style={{ margin: '2px 0 0', fontSize: '.76rem', color: themeMuted }}>
            Open {counts.open || 0} · In progress {counts.in_progress || 0} · Resolved {counts.resolved || 0} · Closed {counts.closed || 0}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, border: 'none', background: '#059669', color: '#FFFFFF', fontSize: '.8rem', fontWeight: 700, cursor: 'pointer' }}
          >
            <i className="fas fa-plus" aria-hidden="true" />
            Create Ticket
          </button>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, border: 'none', background: '#006699', color: '#FFFFFF', fontSize: '.8rem', fontWeight: 700, cursor: loading ? 'wait' : 'pointer', opacity: loading ? 0.7 : 1 }}
          >
            <i className="fas fa-rotate-right" aria-hidden="true" />
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end', marginBottom: 12 }}>
        <label style={{ ...labelStyle, flex: '1 1 200px' }}>
          Search
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tracking ID, guest, booking, subject"
            style={{ padding: '7px 10px', borderRadius: 8, border: `1px solid ${themeBorder}`, background: fieldBg, color: themeText, fontSize: '.8rem', textTransform: 'none', letterSpacing: 'normal', fontWeight: 500 }}
          />
        </label>
        <label style={labelStyle}>
          Status
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={selectStyle}>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
                {o.value ? ` (${counts[o.value] || 0})` : ` (${tickets.length})`}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Category
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} style={selectStyle}>
            <option value="">All categories</option>
            {CATEGORY_OPTIONS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Priority
          <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} style={selectStyle}>
            {PRIORITY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Handled by
          <select value={handlerFilter} onChange={(e) => setHandlerFilter(e.target.value)} style={selectStyle}>
            {HANDLER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Sort
          <select value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} style={selectStyle}>
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        {filtersActive && (
          <button
            type="button"
            onClick={clearFilters}
            style={{ padding: '7px 12px', borderRadius: 8, border: `1px solid ${themeBorder}`, background: 'transparent', color: themeText, fontSize: '.8rem', fontWeight: 700, cursor: 'pointer' }}
          >
            Clear filters
          </button>
        )}
      </div>

      <p style={{ margin: '0 0 8px', fontSize: '.74rem', color: themeMuted }}>
        {visible.length === 0
          ? `Showing 0 of ${tickets.length} ${tickets.length === 1 ? 'ticket' : 'tickets'}`
          : `Showing ${paged.startIndex}–${paged.endIndex} of ${visible.length} ${visible.length === 1 ? 'ticket' : 'tickets'}${visible.length !== tickets.length ? ` (filtered from ${tickets.length})` : ''} · Page ${paged.page} of ${paged.totalPages}`}
      </p>

      <div style={{ overflowX: 'auto', border: `1px solid ${themeBorder}`, borderRadius: 10 }}>
        <table style={{ width: '100%', tableLayout: 'auto', borderCollapse: 'collapse', color: themeText }}>
          <thead>
            <tr>
              <th style={{ ...head, width: 96 }}>Tracking ID</th>
              <th style={head}>Guest</th>
              <th style={head}>Booking</th>
              <th style={head}>Category</th>
              <th style={head}>Ticket</th>
              <th style={{ ...head, width: 76 }}>Status</th>
              <th style={head}>Handled by</th>
              <th style={{ ...head, width: 48 }}>Rating</th>
              <th style={head}>Opened / Updated</th>
              <th style={{ ...head, width: 92 }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={COLUMN_COUNT} style={{ ...cell, color: themeMuted }}>Loading tickets…</td>
              </tr>
            ) : loadError ? (
              <tr>
                <td colSpan={COLUMN_COUNT} style={{ ...cell, color: '#B91C1C' }}>
                  {loadError}{' '}
                  <button type="button" onClick={load} style={{ border: 'none', background: 'none', color: '#006699', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>
                    Try again
                  </button>
                </td>
              </tr>
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={COLUMN_COUNT} style={{ ...cell, color: themeMuted }}>
                  {tickets.length === 0 ? 'No tickets have been filed yet.' : 'No tickets match these filters.'}
                </td>
              </tr>
            ) : (
              paged.items.map((t) => {
                const tone = STATUS_TONE[t.status] || STATUS_TONE.closed;
                return (
                  <tr
                    key={t.id}
                    onClick={() => setSelectedTicketId(String(t.id))}
                    style={{
                      cursor: 'pointer',
                      transition: 'background-color 0.15s ease',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = isLightMode ? '#F8FAFC' : 'rgba(56,189,248,0.08)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                    title="Click to view full ticket form and tracking history"
                  >
                    <td style={{ ...cell, fontFamily: 'var(--font-sans)', fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: isLightMode ? '#006699' : '#38BDF8', whiteSpace: 'nowrap' }}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedTicketId(String(t.id));
                        }}
                        style={{ border: 'none', background: 'none', padding: 0, color: 'inherit', font: 'inherit', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3 }}
                      >
                        {t.tracking_id}
                      </button>
                      {t.priority === 'urgent' && (
                        <span style={{ display: 'block', marginTop: 3, fontSize: '.62rem', fontWeight: 800, color: '#E11D48', fontFamily: 'inherit' }}>URGENT</span>
                      )}
                    </td>
                    <td style={{ ...cell, maxWidth: 145 }}>
                      <b>{t.guest_name || 'Guest'}</b>
                      {t.guest_email && <span style={{ ...sub, wordBreak: 'break-all' }}>{t.guest_email}</span>}
                      {t.guest_phone && <span style={sub}>{t.guest_phone}</span>}
                    </td>
                    <td style={{ ...cell, maxWidth: 112 }}>
                      {t.room_name || t.booking_code ? (
                        <>
                          <b>{t.room_name || 'Booking'}</b>
                          {t.booking_code && <span style={{ ...sub, fontFamily: 'var(--font-sans)', fontVariantNumeric: 'tabular-nums', wordBreak: 'break-word' }}>{t.booking_code}</span>}
                        </>
                      ) : (
                        <span style={{ color: themeMuted }}>No booking</span>
                      )}
                    </td>
                    <td style={{ ...cell, maxWidth: 105 }}>{t.category}</td>
                    <td style={{ ...cell, maxWidth: 200 }}>
                      <b>{t.subject}</b>
                      {t.details && (
                        <span title={t.details} style={{ ...sub, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                          {t.details}
                        </span>
                      )}
                      {t.resolution_note && (
                        <span style={{ ...sub, color: t.status === 'closed' ? (isLightMode ? '#B45309' : '#FBBF24') : (isLightMode ? '#047857' : '#34D399') }}>
                          {t.status === 'closed' ? `Closed reason: ${t.resolution_note}` : `Reply: ${t.resolution_note}`}
                        </span>
                      )}
                    </td>
                    <td style={cell}>
                      <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 7, fontSize: '.68rem', fontWeight: 800, background: tone.bg, color: tone.color, whiteSpace: 'nowrap' }}>
                        {STATUS_LABEL[t.status] || t.status}
                      </span>
                    </td>
                    <td style={{ ...cell, maxWidth: 118 }}>{handlersText(t)}</td>
                    <td style={{ ...cell, whiteSpace: 'nowrap' }}>
                      {t.rating ? `${t.rating}/5` : '—'}
                      {t.feedback && <span title={t.feedback} style={{ ...sub, maxWidth: 90, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.feedback}</span>}
                    </td>
                    <td style={{ ...cell, color: themeMuted, fontSize: '.71rem', maxWidth: 115 }}>
                      {formatWhen(t.created_at)}
                      {t.updated_at && t.updated_at !== t.created_at && <span style={{ ...sub, fontSize: '.68rem' }}>Updated {formatWhen(t.updated_at)}</span>}
                    </td>
                    <td style={{ ...cell, whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                      {t.status === 'closed' ? (
                        <button
                          type="button"
                          onClick={() => setSelectedTicketId(String(t.id))}
                          style={{ padding: '5px 9px', borderRadius: 7, border: `1px solid ${themeBorder}`, background: 'transparent', color: themeText, fontSize: '.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
                        >
                          View
                        </button>
                      ) : (
                        <select
                          aria-label={`Actions for ${t.tracking_id}`}
                          value=""
                          disabled={busyId === t.id}
                          onChange={(e) => {
                            const action = e.target.value as TicketAction | 'view' | '';
                            e.target.value = '';
                            if (action === 'view') {
                              setPendingCloseTicketId(null);
                              setSelectedTicketId(String(t.id));
                            } else if (action === 'close') {
                              setPendingCloseTicketId(String(t.id));
                              setSelectedTicketId(String(t.id));
                            } else if (action) {
                              runAction(t, action);
                            }
                          }}
                          style={{ padding: '5px 24px 5px 8px', borderRadius: 7, border: '1px solid #006699', backgroundColor: '#006699', ...chevronSelectStyle('#FFFFFF'), color: '#FFFFFF', fontSize: '.72rem', fontWeight: 700, cursor: 'pointer' }}
                        >
                          <option value="">{busyId === t.id ? 'Saving…' : 'Actions'}</option>
                          <option value="view">View details</option>
                          {t.status === 'open' && <option value="take">Take this ticket</option>}
                          {t.status !== 'in_progress' && <option value="progress">Mark in progress</option>}
                          {t.status !== 'resolved' && <option value="resolve">Resolve</option>}
                          <option value="close">Close</option>
                        </select>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {visible.length > 0 && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
          <span style={{ fontSize: '.74rem', color: themeMuted }}>
            Max {TICKET_LEDGER_PAGE_SIZE} rows per page · Page {paged.page} of {paged.totalPages}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              disabled={paged.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              style={{
                padding: '5px 11px',
                borderRadius: 7,
                border: `1px solid ${themeBorder}`,
                background: 'transparent',
                color: themeText,
                fontSize: '.75rem',
                fontWeight: 700,
                cursor: paged.page <= 1 ? 'not-allowed' : 'pointer',
                opacity: paged.page <= 1 ? 0.45 : 1,
              }}
            >
              Prev
            </button>
            <button
              type="button"
              disabled={paged.page >= paged.totalPages}
              onClick={() => setPage((p) => Math.min(paged.totalPages, p + 1))}
              style={{
                padding: '5px 11px',
                borderRadius: 7,
                border: `1px solid ${paged.page >= paged.totalPages ? themeBorder : '#006699'}`,
                background: paged.page >= paged.totalPages ? 'transparent' : '#006699',
                color: paged.page >= paged.totalPages ? themeText : '#FFFFFF',
                fontSize: '.75rem',
                fontWeight: 700,
                cursor: paged.page >= paged.totalPages ? 'not-allowed' : 'pointer',
                opacity: paged.page >= paged.totalPages ? 0.45 : 1,
              }}
            >
              Next page
            </button>
          </div>
        </div>
      )}

      {selectedTicket && !receiptBooking && (
        <TicketViewDialog
          key={`${selectedTicket.id}-${pendingCloseTicketId === String(selectedTicket.id) ? 'close' : 'view'}`}
          ticket={selectedTicket}
          isLightMode={isLightMode}
          busy={busyId === selectedTicket.id}
          initialCloseIntent={pendingCloseTicketId === String(selectedTicket.id)}
          onAction={runAction}
          onViewReceipt={(booking) => setReceiptBooking(booking)}
          onClose={() => {
            setPendingCloseTicketId(null);
            setSelectedTicketId(null);
          }}
        />
      )}

      {showCreateModal && (
        <StaffCreateTicketDialog
          isLightMode={isLightMode}
          onCreated={async (created) => {
            setPage(1);
            await load();
            if (created?.id) {
              setPendingCloseTicketId(null);
              setSelectedTicketId(String(created.id));
            }
          }}
          onClose={() => setShowCreateModal(false)}
        />
      )}

      {receiptBooking && (
        <GuestFolioReceiptModal
          booking={receiptBooking}
          onClose={() => setReceiptBooking(null)}
        />
      )}
    </section>
  );
}
