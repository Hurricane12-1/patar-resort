import { admin } from './supabase.js';
import { hashPassword } from './passwords.js';
import { findCustomerByEmail, saveCustomer } from './customerStore.js';
import { escapeLike } from './accountLookup.js';

// A guest can sign in against three places (the sign-in service, the customers table and the server's
// own customer file), and staff have a fourth, so a reset has to change every place that holds a
// password. Each function answers true only when it really changed something.

export async function setSignInPassword(userId, password) {
  try {
    const { error } = await admin.auth.admin.updateUserById(userId, { password });
    return !error;
  } catch {
    return false;
  }
}

export async function setCustomerTablePassword(email, password) {
  try {
    const { data, error } = await admin
      .from('customers')
      .update({ password: hashPassword(password), updated_at: new Date().toISOString() })
      .ilike('email', escapeLike(email))
      .select('id');
    return !error && (data?.length || 0) > 0;
  } catch {
    return false;
  }
}

export async function setStaffPassword({ email, userId }, password) {
  const hash = hashPassword(password);
  const changed = [];
  try {
    const byEmail = await admin.from('employee_accounts').update({ password: hash }).ilike('email', escapeLike(email)).select('id');
    changed.push(!byEmail.error && (byEmail.data?.length || 0) > 0);
    if (userId) {
      const byId = await admin.from('employee_accounts').update({ password: hash }).eq('auth_user_id', userId).select('id');
      changed.push(!byId.error && (byId.data?.length || 0) > 0);
    }
  } catch {
    return false;
  }
  return changed.some(Boolean);
}

export function setLocalStorePassword(email, password) {
  const local = findCustomerByEmail(email);
  if (!local) return false;
  return Boolean(saveCustomer({ ...local, password }));
}
