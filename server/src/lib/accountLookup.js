import { admin } from './supabase.js';
import { findCustomerByEmail } from './customerStore.js';

const AUTH_PAGE_SIZE = 1000;
const AUTH_MAX_PAGES = 5;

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

// The sign-in user list comes in pages, so the address is searched page by page. A lookup that fails
// is reported as failed, because "not found" and "could not look" lead to different decisions.
async function findAuthUser(clean) {
  let page = 1;
  for (let fetched = 0; fetched < AUTH_MAX_PAGES; fetched += 1) {
    let data;
    try {
      const res = await admin.auth.admin.listUsers({ page, perPage: AUTH_PAGE_SIZE });
      if (res.error) return { user: null, failed: true };
      data = res.data;
    } catch {
      return { user: null, failed: true };
    }
    const users = data?.users || [];
    const match = users.find((u) => u.email?.toLowerCase() === clean);
    if (match) return { user: match, failed: false };
    const next = data?.nextPage ?? (users.length === AUTH_PAGE_SIZE ? page + 1 : null);
    if (!next || next <= page) break;
    page = next;
  }
  return { user: null, failed: false };
}

// Looks for the address in every place a guest or staff account can live. A table that is down or a
// missing column means "not found there", never an error.
export async function findAccountByEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  const pattern = escapeLike(clean);
  const auth = await findAuthUser(clean);
  const found = {
    authUser: auth.user,
    authLookupFailed: auth.failed,
    employee: null,
    profile: null,
    customer: null,
    local: findCustomerByEmail(clean),
  };

  found.employee =
    (await firstRow(admin.from('employee_accounts').select('*').ilike('email', pattern))) ||
    (await firstRow(admin.from('employee_accounts').select('*').ilike('employee_id', pattern)));
  found.profile = await firstRow(admin.from('profiles').select('*').ilike('email', pattern));
  found.customer = await firstRow(admin.from('customers').select('id, email, phone, full_name').ilike('email', pattern));
  return found;
}
