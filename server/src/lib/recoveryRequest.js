import { devOtpPreview } from './otpPreview.js';

export const RECOVERY_CODE_TTL_SECONDS = 900;
export const RECOVERY_REPLY_TEXT = 'If that email has an account, a 6-digit code is on its way. It works for 15 minutes.';

// Everyone gets the same reply, so the response cannot be used to find out which addresses have an
// account or a phone number. Only an address with an account is emailed, and only a phone on that
// account is texted.
export async function requestRecoveryCode({ email }, deps) {
  const typed = String(email).trim().toLowerCase();
  deps.enforce({ kind: 'recovery', email: typed });

  const reply = { success: true, message: RECOVERY_REPLY_TEXT, expires_in_seconds: RECOVERY_CODE_TTL_SECONDS };
  const account = await deps.findAccount(typed);
  if (!account) return reply;

  const code = deps.newCode();
  await deps.saveCode(
    `recovery:${account.email}`,
    { code, userId: account.userId || null, email: account.email, attempts: 0, createdAt: deps.now() },
    RECOVERY_CODE_TTL_SECONDS,
  );

  deps.sendEmail({ to: account.email, code, name: account.name }).catch((err) => {
    console.warn(`[Recovery mail] Could not send the code to ${account.email}:`, err.message);
  });

  if (account.phone && (await deps.allowSms(account.phone))) {
    // A one-time code is texted but never written to the notification log.
    deps.sendSms({
      profileId: account.userId || 'guest',
      toPhone: account.phone,
      record: false,
      body: `Rock View Beach Resort: Your account recovery verification code is ${code}. Valid for 15 minutes. Never share this code.`,
    }).catch(() => {});
  }

  return { ...reply, ...devOtpPreview(code) };
}
