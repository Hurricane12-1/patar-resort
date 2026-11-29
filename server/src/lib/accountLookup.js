import { admin } from './supabase.js';
import { findCustomerByEmail } from './customerStore.js';

// ilike treats % and _ as wildcards, and a guest's address can contain both.
export const escapeLike = (value) => String(value).replace(/[\\%_]/g, '\\$&');

export function hasAccount(found) {
  return Boolean(found && (found.authUser || found.employee || found.profile || found.customer || found.local));
}

async function firstRow(query) {
  try {
    const { data } = await query.limit(1);
    return data?.[0] || null;
  } catch {
    return null;
  }
}

// Looks for the address in every place a guest or staff account can live. Each lookup can fail on its own
// (a table that is down, a missing column), so a failure means "not found there", never an error.
export async function findAccountByEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  const pattern = escapeLike(clean);
  const found = { authUser: null, employee: null, profile: null, customer: null, local: findCustomerByEmail(clean) };

  try {
    const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    found.authUser = data?.users?.find((u) => u.email?.toLowerCase() === clean) || null;
  } catch {
    found.authUser = null;
  }

  found.employee =
    (await firstRow(admin.from('employee_accounts').select('*').ilike('email', pattern))) ||
    (await firstRow(admin.from('employee_accounts').select('*').ilike('employee_id', pattern)));
  found.profile = await firstRow(admin.from('profiles').select('*').ilike('email', pattern));
  found.customer = await firstRow(admin.from('customers').select('id, email, phone, full_name').ilike('email', pattern));
  return found;
}
