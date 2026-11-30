import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import '../../styles/account-access-lists.css';
import { api, type AccessListCandidate, type AccessListEntry, type AccessListName } from '../../lib/api';
import { toast } from '../../components/Toasts';

export interface AccessListPanelProps {
  list: AccessListName;
  isLightMode: boolean;
}

type LoadState = 'loading' | 'ready' | 'error';
type SearchState = 'idle' | 'loading' | 'ready' | 'error';

const PANEL_COPY: Record<AccessListName, { title: string; icon: string; intro: string; empty: string; addLabel: string; otherList: AccessListName }> = {
  whitelist: {
    title: 'Whitelist',
    icon: 'fas fa-user-check',
    intro: 'Accounts on the whitelist skip the automatic limits on how many codes and texts are sent to them. The resort-wide limit still applies.',
    empty: 'No accounts are on the whitelist yet.',
    addLabel: 'Add to whitelist',
    otherList: 'blocklist',
  },
  blocklist: {
    title: 'Blocklist',
    icon: 'fas fa-user-slash',
    intro: 'Blocked accounts cannot sign in, ask for a sign-in or sign-up code, start a new account with the same email address or mobile number, or make a booking.',
    empty: 'No accounts are blocked.',
    addLabel: 'Add to blocklist',
    otherList: 'whitelist',
  },
};

const LIGHT_PALETTE: Record<string, string> = {
  '--al-surface': '#FFFFFF',
  '--al-surface-muted': '#F8FAFC',
  '--al-border': '#E2E8F0',
  '--al-text': '#0F172A',
  '--al-muted': '#475569',
  '--al-input-border': '#64748B',
  '--al-button-bg': '#FFFFFF',
  '--al-button-text': '#0F172A',
  '--al-button-hover': '#F1F5F9',
  '--al-primary-bg': '#006699',
  '--al-primary-hover': '#005580',
  '--al-primary-text': '#FFFFFF',
  '--al-focus': '#006699',
  '--al-danger-text': '#B91C1C',
  '--al-whitelist-text': '#047857',
  '--al-whitelist-bg': '#ECFDF5',
  '--al-blocklist-text': '#BE123C',
  '--al-blocklist-bg': '#FFF1F2',
};

const DARK_PALETTE: Record<string, string> = {
  '--al-surface': '#0F172A',
  '--al-surface-muted': '#1E293B',
  '--al-border': '#334155',
  '--al-text': '#E2E8F0',
  '--al-muted': '#94A3B8',
  '--al-input-border': '#64748B',
  '--al-button-bg': '#1E293B',
  '--al-button-text': '#E2E8F0',
  '--al-button-hover': '#334155',
  '--al-primary-bg': '#006699',
  '--al-primary-hover': '#005580',
  '--al-primary-text': '#FFFFFF',
  '--al-focus': '#38BDF8',
  '--al-danger-text': '#FCA5A5',
  '--al-whitelist-text': '#6EE7B7',
  '--al-whitelist-bg': '#064E3B',
  '--al-blocklist-text': '#FDA4AF',
  '--al-blocklist-bg': '#4C0519',
};

function formatAddedDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Unknown'
    : date.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
}

function StatusTag({ list }: { list: AccessListName }) {
  return (
    <span className={`access-list-tag access-list-tag--${list}`}>
      {list === 'whitelist' ? 'On the whitelist' : 'On the blocklist'}
    </span>
  );
}

export const AccessListPanel: React.FC<AccessListPanelProps> = ({ list, isLightMode }) => {
  const copy = PANEL_COPY[list];
  const headingId = useId();
  const searchId = useId();
  const hintId = useId();
  const [entries, setEntries] = useState<AccessListEntry[]>([]);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState('');
  const [queryText, setQueryText] = useState('');
  const [hint, setHint] = useState('');
  const [searchedTerm, setSearchedTerm] = useState('');
  const [candidates, setCandidates] = useState<AccessListCandidate[]>([]);
  const [searchState, setSearchState] = useState<SearchState>('idle');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const loadRun = useRef(0);
  const searchRun = useRef(0);

  const loadEntries = useCallback(async () => {
    const run = ++loadRun.current;
    try {
      const rows = await api.getAccessList(list);
      if (run !== loadRun.current) return;
      setEntries(rows);
      setLoadState('ready');
    } catch (err: any) {
      if (run !== loadRun.current) return;
      setLoadError(err?.message || '');
      setLoadState('error');
    }
  }, [list]);

  const runSearch = useCallback(async (term: string) => {
    const run = ++searchRun.current;
    setSearchState('loading');
    try {
      const rows = await api.searchAccessCandidates(term);
      if (run !== searchRun.current) return;
      setCandidates(rows);
      setSearchState('ready');
    } catch {
      if (run !== searchRun.current) return;
      setSearchState('error');
    }
  }, []);

  useEffect(() => {
    loadEntries();
  }, [loadEntries]);

  const refreshAfterChange = async () => {
    await loadEntries();
    if (searchedTerm) await runSearch(searchedTerm);
  };

  const handleSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const term = queryText.trim();
    if (term.length < 2) {
      setHint('Type at least 2 letters or numbers to search.');
      return;
    }
    setHint('');
    setSearchedTerm(term);
    runSearch(term);
  };

  const addAccount = async (candidate: AccessListCandidate) => {
    setBusyKey(candidate.email);
    try {
      await api.addAccessListEntry(list, candidate.email);
      toast(list === 'whitelist' ? 'Added to the whitelist.' : 'Added to the blocklist.');
      await refreshAfterChange();
    } catch (err: any) {
      toast(err?.message || 'The account could not be added.', true);
    } finally {
      setBusyKey(null);
    }
  };

  const removeAccount = async (entry: AccessListEntry) => {
    const name = entry.full_name || entry.email;
    if (list === 'blocklist' && !window.confirm(`Remove ${name} from the blocklist? They will be able to sign in and make bookings again.`)) {
      return;
    }
    setBusyKey(entry.id);
    try {
      await api.removeAccessListEntry(list, entry.id);
      toast(list === 'whitelist' ? 'Removed from the whitelist.' : 'Removed from the blocklist.');
      await refreshAfterChange();
    } catch (err: any) {
      toast(err?.message || 'The account could not be removed.', true);
    } finally {
      setBusyKey(null);
    }
  };

  const palette = isLightMode ? LIGHT_PALETTE : DARK_PALETTE;
  const otherList = copy.otherList;

  return (
    <section className="access-list-panel" style={palette as React.CSSProperties} aria-labelledby={headingId}>
      <div className="access-list-head">
        <h4 id={headingId}>
          <i className={copy.icon} aria-hidden="true" />
          {copy.title}
        </h4>
        <p>{copy.intro}</p>
      </div>

      <form className="access-list-search" role="search" onSubmit={handleSearch}>
        <label htmlFor={searchId}>Find a customer account to add</label>
        <div className="access-list-search-row">
          <input
            id={searchId}
            className="access-list-input"
            type="search"
            value={queryText}
            onChange={(event) => setQueryText(event.target.value)}
            placeholder="Name, email, or mobile number"
            autoComplete="off"
            aria-describedby={hintId}
          />
          <button type="submit" className="access-list-btn access-list-btn--primary">
            Search
          </button>
        </div>
        <p id={hintId} className="access-list-note" role="status">{hint}</p>
      </form>

      {searchState !== 'idle' && (
        <div className="access-list-results" aria-live="polite">
          {searchState === 'loading' && <p className="access-list-note">Searching…</p>}
          {searchState === 'error' && <p className="access-list-error" role="alert">The search did not work. Try again.</p>}
          {searchState === 'ready' && candidates.length === 0 && (
            <p className="access-list-note">No customer accounts match “{searchedTerm}”.</p>
          )}
          {searchState === 'ready' && candidates.length > 0 && (
            <ul className="access-list-candidates">
              {candidates.map((candidate) => {
                const onThisList = list === 'whitelist' ? candidate.on_whitelist : candidate.on_blocklist;
                const onOtherList = otherList === 'whitelist' ? candidate.on_whitelist : candidate.on_blocklist;
                return (
                  <li key={candidate.email} className="access-list-candidate">
                    <div className="access-list-person">
                      <strong>{candidate.full_name || 'No name on file'}</strong>
                      <span>{candidate.email}</span>
                      <span>{candidate.phone || 'Not on file'}</span>
                    </div>
                    <div className="access-list-candidate-status">
                      {onOtherList && <StatusTag list={otherList} />}
                      {onThisList ? (
                        <span className="access-list-note">Already on the {list}.</span>
                      ) : (
                        <button
                          type="button"
                          className="access-list-btn access-list-btn--primary"
                          onClick={() => addAccount(candidate)}
                          disabled={busyKey === candidate.email}
                        >
                          {copy.addLabel}
                          <span className="access-list-sr-only"> for {candidate.full_name || candidate.email}</span>
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <div className="access-list-current">
        <h5>Accounts on the {list}</h5>
        {loadState === 'loading' && <p className="access-list-note" role="status">Loading the {list}…</p>}
        {loadState === 'error' && (
          <div className="access-list-error-box">
            <p className="access-list-error" role="alert">The {list} could not be loaded. {loadError}</p>
            <button
              type="button"
              className="access-list-btn"
              onClick={() => {
                setLoadState('loading');
                loadEntries();
              }}
            >
              Try again
            </button>
          </div>
        )}
        {loadState === 'ready' && entries.length === 0 && <p className="access-list-note">{copy.empty}</p>}
        {loadState === 'ready' && entries.length > 0 && (
          <div className="access-list-table-wrap">
            <table className="access-list-table">
              <caption className="access-list-sr-only">Accounts on the {list}</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Mobile</th>
                  <th scope="col">Date added</th>
                  <th scope="col">Added by</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td data-label="Name">{entry.full_name || 'No name on file'}</td>
                    <td data-label="Email">{entry.email}</td>
                    <td data-label="Mobile">{entry.phone || 'Not on file'}</td>
                    <td data-label="Date added">{formatAddedDate(entry.added_at)}</td>
                    <td data-label="Added by">{entry.added_by || 'Not recorded'}</td>
                    <td>
                      <button
                        type="button"
                        className={list === 'blocklist' ? 'access-list-btn access-list-btn--danger' : 'access-list-btn'}
                        onClick={() => removeAccount(entry)}
                        disabled={busyKey === entry.id}
                      >
                        Remove
                        <span className="access-list-sr-only"> {entry.full_name || entry.email} from the {list}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
