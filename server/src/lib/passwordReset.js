import { ApiError } from '../middleware/errors.js';
import { RECOVERY_CODE_TTL_SECONDS } from './recoveryRequest.js';

export const RESET_MAX_WRONG_CODES = 5;
export const RESET_DONE_TEXT = 'Your password has been successfully reset. You may now log in with your new password.';

const tries = (n) => `${n} ${n === 1 ? 'try' : 'tries'}`;

// The last step of a password reset. The code is counted on every wrong guess, so the 900,000 possible
// codes cannot be tried one after another, and the new password goes into every place that holds one.
// If any place that has a record for the account cannot be changed, the reset fails and the code stays
// valid: the old password must never keep working in one place while the new one works in another.
export async function resetPasswordWithCode({ email, code, newPassword }, deps) {
  const cleanEmail = String(email).trim().toLowerCase();
  const key = `recovery:${cleanEmail}`;

  const lock = deps.lockout(cleanEmail);
  if (lock.locked) {
    throw new ApiError(429, `Too many wrong codes. Try again in ${Math.ceil(lock.remainingSeconds / 60)} minutes.`);
  }

  const record = await deps.getCode(key);
  if (!record) throw new ApiError(400, 'Invalid or expired recovery code. Please request a new code.');

  if (String(record.code) !== String(code).trim()) {
    const attempts = (record.attempts || 0) + 1;
    await deps.recordFailure(cleanEmail);
    if (attempts >= RESET_MAX_WRONG_CODES) {
      await deps.deleteCode(key);
      throw new ApiError(429, 'Too many wrong codes. Ask for a new code.');
    }
    const ageSeconds = Math.floor((deps.now() - (record.createdAt ?? deps.now())) / 1000);
    await deps.saveCode(key, { ...record, attempts }, Math.max(1, RECOVERY_CODE_TTL_SECONDS - ageSeconds));
    throw new ApiError(400, `That code is not right. ${tries(RESET_MAX_WRONG_CODES - attempts)} left.`);
  }

  const account = await deps.findAccount(cleanEmail);
  const authUserId = account.authUser?.id || account.employee?.auth_user_id || null;
  if (account.authLookupFailed && !account.authUser) {
    throw new ApiError(503, 'The password could not be changed right now. Try again in a moment.');
  }
  if (!authUserId && !account.customer && !account.employee && !account.local) {
    throw new ApiError(404, 'No account matching this email address was found.');
  }

  const failed = [];
  if (authUserId && !(await deps.stores.signIn(authUserId, newPassword))) failed.push('signIn');
  if (account.customer && !(await deps.stores.customers(cleanEmail, newPassword))) failed.push('customers');
  if (account.employee && !(await deps.stores.staff({ email: cleanEmail, userId: authUserId }, newPassword))) failed.push('staff');
  if (account.local && !deps.stores.local(cleanEmail, newPassword)) failed.push('local');
  if (failed.length) {
    throw new ApiError(503, 'The password could not be changed right now. Try again in a moment.');
  }

  await deps.deleteCode(key);
  deps.recordSuccess(cleanEmail);

  const name = account.employee?.full_name || account.profile?.full_name || account.customer?.full_name || account.local?.full_name || 'Guest';
  const phone = account.profile?.phone || account.employee?.phone || account.customer?.phone || null;
  const userId = authUserId || account.profile?.id || account.customer?.id || account.local?.id || null;
  await deps.notify({ to: cleanEmail, name, phone, userId });
  await deps.audit({ userId, email: cleanEmail, name });

  return { success: true, message: RESET_DONE_TEXT };
}
