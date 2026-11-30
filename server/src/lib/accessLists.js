import { ApiError } from '../middleware/errors.js';
import { admin } from './supabase.js';
import { logAuditEvent } from './auditLogger.js';
import { findAccountByEmail, escapeLike } from './accountLookup.js';
import {
  ACCESS_CHECK_FAILED_MESSAGE,
  ACCESS_COLUMNS,
  ACCESS_TABLE,
  BLOCKLIST,
  LISTS_NOT_SET_UP_MESSAGE,
  SETUP_WARNING,
  WHITELIST,
  buildEntryRow,
  describeAccount,
  entryMatches,
  identityKeys,
  isMissingTableError,
  isRegularUserRole,
  toEntryView,
} from './accessListRules.js';

const SEARCH_LIMIT = 20;
const SEARCH_COLUMNS = ['email', 'full_name', 'phone'];

let warnedMissingTable = false;

function warnMissingTable() {
  if (warnedMissingTable) return;
  warnedMissingTable = true;
  console.warn(SETUP_WARNING);
}

function lowerEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function actorName(actor) {
  return actor?.full_name || actor?.email || 'Administrator';
}

async function readRows(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data ?? [];
}

function accessFailure(error, message) {
  if (isMissingTableError(error)) {
    warnMissingTable();
    return new ApiError(503, LISTS_NOT_SET_UP_MESSAGE);
  }
  return new ApiError(500, message);
}

async function readAccessRows(query, message = 'The list could not be loaded.') {
  const { data, error } = await query;
  if (error) throw accessFailure(error, message);
  return data ?? [];
}

// A missing table means nothing is on either list yet, so no account is blocked or exempted by it.
async function matchingRows(list, identity) {
  const keys = identityKeys(identity);
  const lookups = [];
  if (keys.userId) lookups.push(['user_id', keys.userId]);
  if (keys.emailKey) lookups.push(['email_key', keys.emailKey]);
  if (keys.phone) lookups.push(['phone', keys.phone]);
  if (!lookups.length) return [];

  const results = await Promise.all(
    lookups.map(([column, value]) => admin.from(ACCESS_TABLE).select(ACCESS_COLUMNS).eq('list_name', list).eq(column, value)),
  );
  const rows = new Map();
  for (const { data, error } of results) {
    if (error) {
      if (isMissingTableError(error)) {
        warnMissingTable();
        continue;
      }
      throw new Error(error.message);
    }
    for (const row of data ?? []) {
      if (row.list_name === list && entryMatches(row, identity)) rows.set(row.id, row);
    }
  }
  return [...rows.values()];
}

// Fails closed: when the check cannot run, the request is refused rather than let a blocked account through.
export async function isBlocked(identity) {
  try {
    return (await matchingRows(BLOCKLIST, identity)).length > 0;
  } catch (err) {
    console.warn('[Access lists] Block check failed:', err.message);
    throw new ApiError(503, ACCESS_CHECK_FAILED_MESSAGE);
  }
}

export async function assertNotBlocked(identity, message) {
  if (await isBlocked(identity)) throw new ApiError(403, message, { code: 'ACCOUNT_BLOCKED' });
}

// Fails open: when the check cannot run, the normal send limits still apply.
export async function isWhitelisted(identity) {
  try {
    return (await matchingRows(WHITELIST, identity)).length > 0;
  } catch (err) {
    console.warn('[Access lists] Whitelist check failed, so normal send limits apply:', err.message);
    return false;
  }
}

function listRows(list) {
  return readAccessRows(admin.from(ACCESS_TABLE).select(ACCESS_COLUMNS).eq('list_name', list));
}

export async function listEntries(list) {
  const rows = await readAccessRows(
    admin.from(ACCESS_TABLE).select(ACCESS_COLUMNS).eq('list_name', list).order('added_at', { ascending: false }),
  );
  return rows.map(toEntryView);
}

export async function addEntry({ list, email, actor }) {
  const account = describeAccount(await findAccountByEmail(email), email);
  if (!account) throw new ApiError(404, 'No account uses this email address.');
  if (!account.regular) throw new ApiError(422, 'Only customer accounts can be added to this list.');

  const { data, error } = await admin
    .from(ACCESS_TABLE)
    .insert(buildEntryRow({ list, account, addedBy: actorName(actor) }))
    .select(ACCESS_COLUMNS)
    .single();
  if (error?.code === '23505') throw new ApiError(409, `This account is already on the ${list}.`);
  if (error) throw accessFailure(error, 'The account could not be added.');

  await logAuditEvent({
    actor,
    action: 'ACCESS_LIST_ADDED',
    resourceType: 'customer',
    resourceId: account.userId,
    details: { list, email: account.email },
  });
  return toEntryView(data);
}

export async function removeEntry({ list, id, actor }) {
  const removed = await readAccessRows(
    admin.from(ACCESS_TABLE).delete().eq('id', id).eq('list_name', list).select('id, user_id, email'),
    'The account could not be removed.',
  );
  if (!removed.length) throw new ApiError(404, 'This account is not on the list any more.');

  await logAuditEvent({
    actor,
    action: 'ACCESS_LIST_REMOVED',
    resourceType: 'customer',
    resourceId: removed[0].user_id || removed[0].email,
    details: { list, email: removed[0].email },
  });
  return { removed: true };
}

async function matchAccountRows(table, columns, pattern) {
  const batches = await Promise.all(
    SEARCH_COLUMNS.map((column) => readRows(admin.from(table).select(columns).ilike(column, pattern).limit(SEARCH_LIMIT))),
  );
  return batches.flat();
}

// Customer accounts only. Staff and administrator accounts never appear, so they cannot be listed.
export async function searchRegularAccounts(query) {
  const term = String(query || '').trim().slice(0, 80);
  if (term.length < 2) return [];
  const pattern = `%${escapeLike(term)}%`;

  const [profiles, customers, employees, whitelist, blocklist] = await Promise.all([
    matchAccountRows('profiles', 'id, email, full_name, phone, role', pattern),
    matchAccountRows('customers', 'id, email, full_name, phone', pattern),
    readRows(admin.from('employee_accounts').select('email')),
    listRows(WHITELIST),
    listRows(BLOCKLIST),
  ]);

  const staffEmails = new Set(employees.map((row) => lowerEmail(row.email)));
  const accounts = new Map();
  for (const row of [...profiles, ...customers]) {
    const email = lowerEmail(row.email);
    if (email && !accounts.has(email)) accounts.set(email, row);
  }

  return [...accounts.entries()]
    .filter(([email, row]) => !staffEmails.has(email) && isRegularUserRole(row.role))
    .map(([email, row]) => ({ user_id: String(row.id), email, full_name: row.full_name || '', phone: row.phone || '' }))
    .sort((a, b) => a.full_name.localeCompare(b.full_name) || a.email.localeCompare(b.email))
    .slice(0, SEARCH_LIMIT)
    .map((account) => {
      const identity = { userId: account.user_id, email: account.email };
      return {
        ...account,
        on_whitelist: whitelist.some((row) => entryMatches(row, identity)),
        on_blocklist: blocklist.some((row) => entryMatches(row, identity)),
      };
    });
}
