import { normalizeEmailKey } from './authSendGuard.js';
import { normalizeEmployeeRole } from '../middleware/auth.js';

export const WHITELIST = 'whitelist';
export const BLOCKLIST = 'blocklist';
export const ACCESS_LISTS = [WHITELIST, BLOCKLIST];
export const ACCESS_TABLE = 'account_access_entries';
export const ACCESS_COLUMNS = 'id, list_name, user_id, email, email_key, phone, full_name, added_by, added_at';

export const BLOCKED_SIGN_IN_MESSAGE = 'This account cannot sign in. Please contact the front desk.';
export const BLOCKED_SIGN_UP_MESSAGE = 'This email address or mobile number cannot be used to create an account. Please contact the front desk.';
export const BLOCKED_BOOKING_MESSAGE = 'This account cannot make bookings. Please contact the front desk.';
export const ACCESS_CHECK_FAILED_MESSAGE = 'We could not check this account just now. Please try again in a few minutes.';
export const LISTS_NOT_SET_UP_MESSAGE = 'The account lists are not set up yet. Ask the person who runs the server to finish the setup.';
export const SETUP_WARNING = '[Access lists] The account_access_entries table is missing. Run ACCOUNT-ACCESS-LISTS-SETUP.txt in the Supabase SQL editor. Until then the lists are not checked.';

const MISSING_TABLE_CODES = new Set(['42P01', 'PGRST205']);

export function isMissingTableError(error) {
  return MISSING_TABLE_CODES.has(error?.code);
}

// Phone numbers are compared in the 11-digit form sign-up uses, such as 09171234567.
export function canonicalPhone(phone) {
  return String(phone || '').replace(/\D/g, '').replace(/^63(?=\d{10})/, '0').slice(0, 11);
}

export function identityKeys({ userId, email, phone } = {}) {
  return {
    userId: userId ? String(userId) : '',
    emailKey: email ? normalizeEmailKey(email) : '',
    phone: canonicalPhone(phone),
  };
}

// Compares only the fields the caller passes in. Sign-in leaves out the phone, so a number shared by a
// family does not block every account that uses it.
export function entryMatches(row, identity) {
  const keys = identityKeys(identity);
  if (keys.userId && row.user_id === keys.userId) return true;
  if (keys.emailKey && row.email_key === keys.emailKey) return true;
  return Boolean(keys.phone && row.phone === keys.phone);
}

export function isRegularUserRole(rawRole) {
  return normalizeEmployeeRole(rawRole) === 'customer';
}

// Reads what the account lookup found. `regular` is false for staff and administrator accounts.
export function describeAccount(found, typedEmail) {
  const { authUser, employee, profile, customer, local } = found || {};
  if (!(authUser || employee || profile || customer || local)) return null;
  const userId = profile?.id || customer?.id || authUser?.id || local?.id;
  if (!userId) return null;
  return {
    userId: String(userId),
    email: String(profile?.email || customer?.email || authUser?.email || local?.email || typedEmail || '').trim().toLowerCase(),
    name: profile?.full_name || customer?.full_name || authUser?.user_metadata?.full_name || local?.full_name || '',
    phone: profile?.phone || customer?.phone || authUser?.user_metadata?.phone || local?.phone || '',
    regular: !employee && [profile?.role, authUser?.user_metadata?.role].every(isRegularUserRole),
  };
}

export function buildEntryRow({ list, account, addedBy }) {
  return {
    list_name: list,
    user_id: account.userId,
    email: account.email,
    email_key: normalizeEmailKey(account.email),
    phone: canonicalPhone(account.phone) || null,
    full_name: account.name || '',
    added_by: addedBy || '',
  };
}

export function toEntryView(row) {
  return {
    id: row.id,
    list: row.list_name,
    user_id: row.user_id || null,
    email: row.email,
    phone: row.phone || '',
    full_name: row.full_name || '',
    added_at: row.added_at,
    added_by: row.added_by || '',
  };
}
