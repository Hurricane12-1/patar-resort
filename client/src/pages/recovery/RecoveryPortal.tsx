import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient.ts';
import { api } from '../../lib/api.ts';
import { normalizeRole } from '../../lib/rbac.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { toast } from '../../components/Toasts.tsx';
import { money, fmtDate } from '../../lib/format.ts';
import { ResortSpinner } from '../../components/LoadingAnimations.tsx';

function queueErrorText(raw?: string): string {
  return /token|unauthori[sz]ed|forbidden|expired|sign.?in/i.test(raw || '')
    ? 'Your sign-in has ended. Sign in again to see the queue.'
    : 'The queue could not be loaded. Try again in a moment.';
}

export default function RecoveryPortal() {
  const [searchParams] = useSearchParams();
  const filterRef = searchParams.get('ref');
  const { adminProfile, staffProfile, adminSession, staffSession, setAuthOpen } = useAuth();
  const activeSession = adminSession || staffSession;
  const isAuthenticated = Boolean(activeSession);
  const activeProfile = adminProfile || staffProfile;
  const decisionProfile = staffProfile || adminProfile;
  const canDecide = ['administrator', 'receptionist', 'accounting'].includes(normalizeRole(decisionProfile?.role));

  const [activeTab, setActiveTab] = useState<'cases' | 'audit'>('cases');
  const [disputedBookings, setDisputedBookings] = useState<any[]>([]);
  const [auditEvents, setAuditEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [casesFailed, setCasesFailed] = useState(false);

  // Selected Booking for State Transition
  const [selectedBooking, setSelectedBooking] = useState<any | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const fetchLiveRecoveryData = async () => {
    setLoading(true);
    setErrorMsg(null);
    setCasesFailed(false);
    try {
      const data = await api.escalationCases();
      setDisputedBookings(data.cases || []);
      setAuditEvents(data.events || []);
      if (data.events_error) setErrorMsg('The audit log could not be loaded. The reservation list loaded normally.');
    } catch (err: any) {
      setErrorMsg(queueErrorText(err?.message));
      setCasesFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLiveRecoveryData();

    // Realtime Postgres Change Subscription
    const channel = supabase
      .channel('recovery_live_sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reservations' }, () => {
        fetchLiveRecoveryData();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Action 1: Database State Transition -> Resolve & Restore (to 'confirmed')
  const handleResolveAndRestore = async (booking: any) => {
    if (!resolutionNote.trim()) {
      toast('Please provide a resolution audit note.', true);
      return;
    }
    setActionBusy(true);
    try {
      const result = await api.resolveEscalationCase(booking.id, resolutionNote.trim());
      const auditNote = result.audit_recorded ? '' : ` The audit entry did not save: ${result.audit_error || 'unknown error'}.`;
      toast(`✅ Reservation ${booking.id.slice(0, 8)} restored to CONFIRMED.${auditNote}`, !result.audit_recorded);
      setSelectedBooking(null);
      setResolutionNote('');
      fetchLiveRecoveryData();
    } catch (err: any) {
      toast(err.message || 'The case was not updated. Try again.', true);
    } finally {
      setActionBusy(false);
    }
  };

  // Action 2: Database State Transition -> Escalate to Executive Governance (/admin)
  const handleEscalateToAdmin = async (booking: any) => {
    if (!resolutionNote.trim()) {
      toast('Please provide reason for elevating to executive governance.', true);
      return;
    }
    setActionBusy(true);
    try {
      const result = await api.escalateCaseToGovernance(booking.id, resolutionNote.trim());
      const auditNote = result.audit_recorded ? '' : ` The audit entry did not save: ${result.audit_error || 'unknown error'}.`;
      toast(`⚠️ Reservation ${booking.id.slice(0, 8)} elevated to Executive Governance (/admin).${auditNote}`, !result.audit_recorded);
      setSelectedBooking(null);
      setResolutionNote('');
      fetchLiveRecoveryData();
    } catch (err: any) {
      toast(err.message || 'The governance escalation was not saved. Try again.', true);
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="container section" style={{ maxWidth: 1200, margin: '0 auto', padding: '0 20px' }}>
      
      {/* 1. AUTHENTICATED STATUS CONFIRMATION CARD */}
      {isAuthenticated ? (
        <div style={{
          background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.14), rgba(5, 150, 105, 0.22))',
          border: '1px solid rgba(16, 185, 129, 0.45)',
          borderRadius: 16,
          padding: '20px 24px',
          marginBottom: 24,
          boxShadow: '0 8px 30px rgba(0, 0, 0, 0.35)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{
              width: 50,
              height: 50,
              borderRadius: 14,
              background: 'rgba(16, 185, 129, 0.22)',
              border: '1px solid rgba(16, 185, 129, 0.55)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#10B981',
              fontSize: '1.5rem',
              flexShrink: 0,
            }}>
              <i className="fas fa-circle-check" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '.72rem', fontWeight: 800, color: '#34D399', letterSpacing: '.18em', textTransform: 'uppercase' }}>
                  AUTHENTICATED STATUS CONFIRMED
                </span>
                <span style={{
                  fontSize: '.65rem',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: 12,
                  background: 'rgba(16, 185, 129, 0.25)',
                  border: '1px solid #10B981',
                  color: '#A7F3D0',
                }}>
                  🟢 Logged In
                </span>
              </div>
              <h3 className="serif" style={{ fontSize: '1.35rem', color: '#FFFFFF', margin: '4px 0 2px' }}>
                {activeProfile?.full_name || activeProfile?.username || activeProfile?.email || 'Authenticated User'}
              </h3>
              <div style={{ fontSize: '.82rem', color: '#CBD5E1' }}>
                Role: <strong style={{ color: '#FBBF24', textTransform: 'capitalize' }}>{activeProfile?.role || 'Authenticated Member'}</strong> · Email: <span style={{ color: '#E2E8F0' }}>{activeProfile?.email || activeSession?.user?.email || 'Active Verified'}</span> · Data: <span style={{ color: '#34D399' }}>Live server data</span>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <div style={{
              fontSize: '.75rem',
              padding: '8px 14px',
              borderRadius: 10,
              background: 'rgba(15, 23, 42, 0.75)',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              color: '#A7F3D0',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}>
              <i className="fas fa-shield-halved" style={{ color: '#10B981' }} />
              Session Verified & Active
            </div>
          </div>
        </div>
      ) : (
        <div style={{
          background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.12), rgba(217, 119, 6, 0.18))',
          border: '1px solid rgba(245, 158, 11, 0.35)',
          borderRadius: 16,
          padding: '20px 24px',
          marginBottom: 24,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{
              width: 50,
              height: 50,
              borderRadius: 14,
              background: 'rgba(245, 158, 11, 0.2)',
              border: '1px solid rgba(245, 158, 11, 0.5)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#F59E0B',
              fontSize: '1.5rem',
              flexShrink: 0,
            }}>
              <i className="fas fa-circle-info" />
            </div>
            <div>
              <span style={{ fontSize: '.72rem', fontWeight: 800, color: '#FBBF24', letterSpacing: '.18em', textTransform: 'uppercase' }}>
                SESSION STATUS: GUEST (NOT LOGGED IN)
              </span>
              <h3 className="serif" style={{ fontSize: '1.25rem', color: '#FFFFFF', margin: '4px 0 2px' }}>
                No Active Session Detected
              </h3>
              <p style={{ fontSize: '.82rem', color: '#CBD5E1', margin: 0 }}>
                Sign in with your account to confirm your identity and access active operational resolution permissions.
              </p>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-sky"
            onClick={() => setAuthOpen(true)}
            style={{ fontWeight: 700 }}
          >
            <i className="fas fa-sign-in-alt" style={{ marginRight: 6 }} />
            Sign In to Account
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div style={{
        background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.15), rgba(180, 83, 9, 0.25))',
        border: '1px solid rgba(245, 158, 11, 0.4)',
        borderRadius: 16,
        padding: '24px 28px',
        marginBottom: 24,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 16,
      }}>
        <div>
          <span className="label" style={{ color: '#FBBF24', letterSpacing: '.18em' }}>
            SPECIALIZED RESOLUTION & RESTORATION CONSOLE
          </span>
          <h2 className="serif" style={{ fontSize: '2rem', color: '#FFFFFF', margin: '4px 0 6px' }}>
            Incident Triage & Rapid Intervention
          </h2>
          <p style={{ color: '#E2E8F0', fontSize: '.88rem', margin: 0, maxWidth: 640, lineHeight: 1.5 }}>
            Reservations that guests disputed, or that staff flagged or cancelled, wait here for a decision.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 12 }}>
          <div style={{
            background: 'rgba(15, 23, 42, 0.8)',
            border: '1px solid rgba(245, 158, 11, 0.3)',
            borderRadius: 12,
            padding: '12px 18px',
            textAlign: 'center',
          }}>
            <span style={{ fontSize: '.7rem', color: '#FBBF24', fontWeight: 700, textTransform: 'uppercase' }}>Live Flagged</span>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#FFFFFF' }}>
              {disputedBookings.length}
            </div>
          </div>

          <div style={{
            background: 'rgba(15, 23, 42, 0.8)',
            border: '1px solid rgba(56, 189, 248, 0.3)',
            borderRadius: 12,
            padding: '12px 18px',
            textAlign: 'center',
          }}>
            <span style={{ fontSize: '.7rem', color: '#38BDF8', fontWeight: 700, textTransform: 'uppercase' }}>Audit Logs</span>
            <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#FFFFFF' }}>
              {auditEvents.length}
            </div>
          </div>
        </div>
      </div>

      {/* Primary Navigation Tabs */}
      <div style={{ display: 'flex', gap: 10, borderBottom: '1px solid rgba(255, 255, 255, 0.1)', paddingBottom: 12, marginBottom: 20 }}>
        <button
          type="button"
          onClick={() => setActiveTab('cases')}
          style={{
            padding: '8px 16px',
            borderRadius: 8,
            fontSize: '.82rem',
            fontWeight: 700,
            cursor: 'pointer',
            border: activeTab === 'cases' ? '1px solid #F59E0B' : '1px solid transparent',
            background: activeTab === 'cases' ? 'rgba(245, 158, 11, 0.2)' : 'transparent',
            color: activeTab === 'cases' ? '#FDE68A' : '#94A3B8',
          }}
        >
          <i className="fas fa-folder-open" style={{ marginRight: 6 }} />
          Disputed Reservations ({disputedBookings.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('audit')}
          style={{
            padding: '8px 16px',
            borderRadius: 8,
            fontSize: '.82rem',
            fontWeight: 700,
            cursor: 'pointer',
            border: activeTab === 'audit' ? '1px solid #F59E0B' : '1px solid transparent',
            background: activeTab === 'audit' ? 'rgba(245, 158, 11, 0.2)' : 'transparent',
            color: activeTab === 'audit' ? '#FDE68A' : '#94A3B8',
          }}
        >
          <i className="fas fa-history" style={{ marginRight: 6 }} />
          Escalation Audit Trail ({auditEvents.length})
        </button>
      </div>

      {/* Error Banner */}
      {errorMsg && (
        <div
          role="alert"
          style={{
            background: 'rgba(239, 68, 68, 0.15)',
            border: '1px solid #EF4444',
            color: '#FCA5A5',
            padding: '12px 16px',
            borderRadius: 10,
            marginBottom: 16,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <span>
            <i className="fas fa-triangle-exclamation" style={{ marginRight: 8 }} aria-hidden="true" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={fetchLiveRecoveryData}
            disabled={loading}
            style={{
              padding: '6px 14px',
              borderRadius: 8,
              border: '1px solid rgba(252, 165, 165, 0.6)',
              background: 'transparent',
              color: '#FCA5A5',
              fontSize: '.78rem',
              fontWeight: 700,
              cursor: loading ? 'wait' : 'pointer',
            }}
          >
            Try again
          </button>
        </div>
      )}

      {/* TAB 1: DISPUTED RESERVATIONS (100% LIVE SUPABASE DATA) */}
      {activeTab === 'cases' && (
        <div>
          {loading && disputedBookings.length === 0 ? (
            <div style={{ padding: '48px 16px', display: 'flex', justifyContent: 'center' }}>
              <ResortSpinner
                size="lg"
                variant="amber"
                icon="shield-halved"
                message="Fetching flagged & disputed cases…"
                submessage="Querying live reservations with disputed, escalated, or maintenance status."
              />
            </div>
          ) : disputedBookings.length === 0 ? (
            casesFailed ? null : (
              <div style={{
                background: 'rgba(15, 23, 42, 0.6)',
                border: '1px dashed rgba(255, 255, 255, 0.15)',
                borderRadius: 14,
                padding: '48px 24px',
                textAlign: 'center',
                color: '#94A3B8',
              }}>
                <i className="fas fa-check-double" style={{ fontSize: '2.4rem', color: '#10B981', marginBottom: 12 }} />
                <h4 style={{ color: '#FFFFFF', margin: '0 0 6px', fontSize: '1.2rem' }}>Queue is Clear</h4>
                <p style={{ margin: 0, fontSize: '.88rem' }}>
                  No flagged, disputed, or cancelled reservations need a decision right now.
                </p>
              </div>
            )
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {disputedBookings.map((item) => {
                const isTarget = filterRef && item.id.includes(filterRef);
                return (
                  <div
                    key={item.id}
                    style={{
                      background: 'rgba(15, 23, 42, 0.85)',
                      border: isTarget ? '2px solid #F59E0B' : '1px solid rgba(255, 255, 255, 0.12)',
                      borderRadius: 14,
                      padding: '16px 20px',
                      boxShadow: '0 4px 16px rgba(0,0,0,0.3)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 14,
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 280 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                        <span style={{ fontSize: '.78rem', fontWeight: 800, color: '#FBBF24' }}>
                          ID: {item.id.slice(0, 8)}…
                        </span>
                        <span style={{
                          fontSize: '.65rem',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 4,
                          background: item.status === 'disputed' ? 'rgba(239, 68, 68, 0.2)' : 'rgba(245, 158, 11, 0.2)',
                          color: item.status === 'disputed' ? '#F87171' : '#FBBF24',
                          border: `1px solid ${item.status === 'disputed' ? 'rgba(239, 68, 68, 0.4)' : 'rgba(245, 158, 11, 0.4)'}`,
                          textTransform: 'uppercase',
                        }}>
                          {item.status}
                        </span>
                        <span style={{ fontSize: '.72rem', color: '#94A3B8' }}>{fmtDate(item.created_at)}</span>
                      </div>

                      <h4 style={{ color: '#FFFFFF', margin: '2px 0 4px', fontSize: '1rem' }}>
                        Guest: <strong style={{ color: '#38BDF8' }}>{item.guest_name || 'Guest'}</strong> · {item.rooms?.name || 'Resort Room'}
                      </h4>
                      <div style={{ fontSize: '.78rem', color: '#94A3B8', marginBottom: 6 }}>
                        Contact: {item.phone || item.email || 'N/A'} · Stay: {fmtDate(item.check_in)} → {fmtDate(item.check_out)} · Total: {money(item.total_php)}
                      </div>
                      {item.notes && (
                        <p style={{ color: '#CBD5E1', fontSize: '.84rem', margin: 0, lineHeight: 1.45, background: 'rgba(30, 41, 59, 0.5)', padding: '6px 10px', borderRadius: 6 }}>
                          <strong style={{ color: '#FBBF24' }}>Notes / Flags:</strong> {item.notes}
                        </p>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-sky"
                        style={{ background: '#F59E0B', borderColor: '#D97706', color: '#0F172A', fontWeight: 800 }}
                        onClick={() => setSelectedBooking(item)}
                      >
                        <i className="fas fa-wrench" style={{ marginRight: 6 }} />
                        Review & Intervene
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: AUDIT TRAIL (100% LIVE SUPABASE AUDIT LOGS) */}
      {activeTab === 'audit' && (
        <div style={{ background: 'rgba(15, 23, 42, 0.85)', borderRadius: 16, border: '1px solid rgba(255, 255, 255, 0.1)', padding: 24 }}>
          <h3 className="serif" style={{ fontSize: '1.4rem', margin: '0 0 12px' }}>
            Live Escalation Audit Log
          </h3>
          <p style={{ color: '#94A3B8', fontSize: '.84rem', marginBottom: 16 }}>
            Every handoff between the guest, staff, recovery, and admin areas is written to the audit log.
          </p>

          {auditEvents.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '30px 0', color: '#94A3B8' }}>
              No escalation audit records found in the live database.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {auditEvents.map((ev) => (
                <div key={ev.id} style={{ fontSize: '.82rem', padding: '10px 14px', background: 'rgba(30, 41, 59, 0.5)', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong style={{ color: '#FBBF24' }}>{ev.action}</strong>
                    <div style={{ color: '#94A3B8', fontSize: '.74rem', marginTop: 2 }}>
                      Actor: {ev.actor_email || 'System'} ({ev.actor_role || 'system'}) · {fmtDate(ev.created_at)}
                    </div>
                  </div>
                  <span style={{ fontSize: '.74rem', color: '#38BDF8', fontFamily: 'var(--font-sans)', fontVariantNumeric: 'tabular-nums' }}>
                    {typeof ev.details === 'object' ? JSON.stringify(ev.details).slice(0, 60) + '…' : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Review & State Transition Modal */}
      {selectedBooking && (
        <div className="modal-overlay" onClick={() => !actionBusy && setSelectedBooking(null)} style={{ zIndex: 99999 }}>
          <div className="modal" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <span className="label" style={{ color: '#F59E0B' }}>Case decision</span>
                <h3 className="serif" style={{ fontSize: '1.4rem', margin: '4px 0 0' }}>Intervene: {selectedBooking.id.slice(0, 8)}</h3>
              </div>
              <button
                disabled={actionBusy}
                style={{ background: 'none', border: 'none', color: '#94A3B8', fontSize: '1.4rem', cursor: 'pointer' }}
                onClick={() => setSelectedBooking(null)}
              >
                ×
              </button>
            </div>

            <div style={{ background: 'rgba(30, 41, 59, 0.6)', padding: '12px 16px', borderRadius: 10, margin: '14px 0' }}>
              <div style={{ fontSize: '.78rem', color: '#94A3B8' }}>Current Notes / Flagged Data:</div>
              <div style={{ color: '#FFFFFF', fontSize: '.88rem', marginTop: 4 }}>{selectedBooking.notes || 'None recorded'}</div>
            </div>

            <div className="field">
              <label>RESOLUTION AUDIT NOTE (REQUIRED)</label>
              <textarea
                rows={3}
                placeholder="State the resolution executed (e.g. room reallocated, billing credit applied, keycode regenerated)..."
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 20 }}>
              {canDecide ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  style={{
                    fontSize: '.76rem',
                    fontWeight: 700,
                    color: '#C4B5FD',
                    background: 'rgba(139, 92, 246, 0.15)',
                    border: '1px solid rgba(139, 92, 246, 0.4)',
                    padding: '8px 14px',
                    borderRadius: 8,
                    cursor: 'pointer',
                  }}
                  onClick={() => handleEscalateToAdmin(selectedBooking)}
                >
                  <i className="fas fa-crown" style={{ marginRight: 6 }} />
                  Escalate to Governance (/admin)
                </button>
              ) : (
                <span style={{ fontSize: '.76rem', color: '#94A3B8' }}>
                  Front desk, accounting, or an administrator resolves this case.
                </span>
              )}

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={actionBusy}
                  onClick={() => setSelectedBooking(null)}
                >
                  Cancel
                </button>
                {canDecide && (
                  <button
                    type="button"
                    className="btn btn-sky"
                    disabled={actionBusy}
                    style={{ background: '#10B981', borderColor: '#059669', color: '#FFFFFF', fontWeight: 800 }}
                    onClick={() => handleResolveAndRestore(selectedBooking)}
                  >
                    <i className="fas fa-check-circle" style={{ marginRight: 6 }} />
                    {actionBusy ? 'Updating…' : 'Resolve & Restore'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
