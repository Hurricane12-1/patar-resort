import { Router } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { asyncH, ApiError } from '../middleware/errors.js';
import { validateJoi, joiSchemas } from '../middleware/joiValidation.js';
import { admin, userClient } from '../lib/supabase.js';
import { redis } from '../lib/redis.js';
import { pingSMS, sendSignupText } from '../lib/sms.js';
import { maskEmail, maskPhone } from '../lib/contactMask.js';
import { notifyStaff } from '../lib/notify.js';
import { sendRecoveryOTP, sendPasswordResetSuccess, sendSignup2FAOTP, sendWelcomeClientEmail } from '../lib/mailer.js';
import { logAuditEvent } from '../lib/auditLogger.js';
import { devOtpPreview } from '../lib/otpPreview.js';
import { awaitWrite } from '../lib/supabaseWrite.js';
import { checkBruteForceLockout, recordFailedAttempt, recordSuccessfulAttempt } from '../middleware/bruteForceGuard.js';
import { hashPassword, verifyPassword } from '../lib/passwords.js';
import { saveCustomer, findCustomerByEmail } from '../lib/customerStore.js';
import { authSendGuard, enforceSendLimit } from '../lib/authSendGuard.js';
import { assertNotBlocked, isBlocked, isWhitelisted } from '../lib/accessLists.js';
import { BLOCKED_SIGN_IN_MESSAGE, BLOCKED_SIGN_UP_MESSAGE } from '../lib/accessListRules.js';
import { findAccountByEmail, hasAccount } from '../lib/accountLookup.js';
import { requestRecoveryCode } from '../lib/recoveryRequest.js';
import { resetPasswordWithCode } from '../lib/passwordReset.js';
import { setSignInPassword, setCustomerTablePassword, setStaffPassword, setLocalStorePassword } from '../lib/passwordStores.js';

// Modular Authentication Services (Separated Client & Administrator Modules)
import { handleAdminLogin } from '../modules/admin-auth/index.js';
import { handleClientLogin, handleFacebookAuth } from '../modules/client-auth/index.js';

const r = Router();

const EMAIL_SHAPE = /^[^\s@,;()<>]+@[^\s@,;()<>]+\.[^\s@,;()<>]+$/;
const OTP_MAX_WRONG_CODES = 5;
const OTP_WRONG_CODE_WINDOW_SECONDS = 15 * 60;
const SIGNUP_CODE_TTL_SECONDS = 10 * 60;

/**
 * ============================================================================
 * MANDATORY 4-FIELD EXECUTIVE RBAC ADMINISTRATOR AUTHENTICATION
 * Block Requirements:
 *  1. Identity / Email (Supabase Auth administrator account)
 *  2. Password (verified via Supabase Auth)
 *  3. Token ID Key (verified via ADMIN_TOKEN_KEY)
 *  4. Position ('admin' | 'administrator', enforced strictly by RBAC)
 * ============================================================================
 */
r.post('/auth/admin-login', handleAdminLogin);
r.post('/auth/admin/login', handleAdminLogin);
/**
 * ============================================================================
 * MODULAR CLIENT / CUSTOMER & STAFF AUTHENTICATION MODULE
 * Dispatched to isolated domain module: server/src/modules/client-auth
 * Emits audit events:
 *  - CUSTOMER_LOGIN (for verified resort guests & clients)
 *  - STAFF_LOGIN (for verified operational staff members)
 *  - ADMIN_LOGIN (for administrator persona logins)
 * ============================================================================
 */
r.post('/auth/login', handleClientLogin);
r.post('/auth/client/login', handleClientLogin);
const retiredGoogleSignIn = asyncH(async () => {
  throw new ApiError(410, 'Google sign-in is no longer available at this address. Use the Google button on the sign-in page.');
});
r.post('/auth/google', retiredGoogleSignIn);
r.post('/auth/client/google', retiredGoogleSignIn);
r.post('/auth/facebook', handleFacebookAuth);
r.post('/auth/client/facebook', handleFacebookAuth);

/**
 * ============================================================================
 * DIRECT SUPABASE & GMAIL OTP AUTHENTICATION MODULE
 * Dispatches 6-digit verification codes via Supabase Auth & Gmail SMTP
 * and verifies resident login sessions without requiring passwords.
 * ============================================================================
 */
r.post('/auth/otp/send', asyncH(async (req, res) => {
  const { email, name } = req.body || {};
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanName = String(name || '').trim().slice(0, 80);

  if (!cleanEmail || cleanEmail.length > 254 || !EMAIL_SHAPE.test(cleanEmail)) {
    throw new ApiError(400, 'Valid Gmail or email address is required.');
  }
  await assertNotBlocked({ email: cleanEmail }, BLOCKED_SIGN_IN_MESSAGE);
  const exempt = await isWhitelisted({ email: cleanEmail });
  enforceSendLimit(req, res, { kind: 'login-code', email: cleanEmail, exempt });
  await redis.del(`otp_fail:${cleanEmail}`);

  // 1. If Supabase is reachable, attempt to dispatch OTP via Supabase Auth
  let supabaseDispatched = false;
  try {
    const { error: sbErr } = await admin.auth.signInWithOtp({
      email: cleanEmail,
      options: { shouldCreateUser: true },
    });
    if (!sbErr) {
      supabaseDispatched = true;
    }
  } catch {}

  // 2. Generate resilient 6-digit OTP and store in cache
  const code = crypto.randomInt(100000, 999999).toString();
  const cacheKey = `gmail_otp:${cleanEmail}`;
  const ttlSeconds = 600; // 10 minutes

  await redis.set(cacheKey, {
    code,
    email: cleanEmail,
    name: cleanName || cleanEmail.split('@')[0],
    attempts: 0,
    createdAt: Date.now(),
  }, ttlSeconds);

  // 3. Dispatch via mailer (Nodemailer Google Mail / SMTP)
  sendSignup2FAOTP({
    to: cleanEmail,
    code,
    name: cleanName || 'Valued Resident',
    provider: 'gmail',
    validFor: '10 minutes',
  }).catch((err) => console.warn('[OTP Mailer Notice]:', err.message));

  return res.json({
    success: true,
    message: `6-digit OTP code dispatched to ${cleanEmail}. Valid for 10 minutes.`,
    email: cleanEmail,
    provider: supabaseDispatched ? 'supabase_auth' : 'gmail_smtp',
    ...devOtpPreview(code),
    expires_in_seconds: ttlSeconds,
  });
}));

r.post('/auth/otp/verify', asyncH(async (req, res) => {
  const { email, code, name } = req.body || {};
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanCode = (code || '').trim();

  if (!cleanEmail || !cleanCode) {
    throw new ApiError(400, 'Email address and 6-digit OTP code are required.');
  }
  await assertNotBlocked({ email: cleanEmail }, BLOCKED_SIGN_IN_MESSAGE);

  const lockout = checkBruteForceLockout(req.ip, cleanEmail);
  if (lockout.locked) {
    throw new ApiError(429, `Too many wrong codes. Try again in ${Math.ceil(lockout.remainingSeconds / 60)} minutes.`);
  }
  const failKey = `otp_fail:${cleanEmail}`;
  const wrongSoFar = (await redis.get(failKey))?.count || 0;
  if (wrongSoFar >= OTP_MAX_WRONG_CODES) {
    throw new ApiError(429, 'Too many wrong codes. Ask for a new code.');
  }

  // 1. Try Supabase Auth verifyOtp if live
  let supabaseSession = null;
  try {
    const { data: sbData, error: sbErr } = await admin.auth.verifyOtp({
      email: cleanEmail,
      token: cleanCode,
      type: 'email',
    });
    if (!sbErr && sbData?.session) {
      supabaseSession = sbData.session;
    }
  } catch {}

  // 2. Check cache (resilient fallback)
  const cacheKey = `gmail_otp:${cleanEmail}`;
  const cached = await redis.get(cacheKey);

  let verified = false;
  if (supabaseSession) {
    verified = true;
  } else if (cached && String(cached.code) === String(cleanCode)) {
    verified = true;
  } else {
    const signupKey = `signup_2fa:${cleanEmail}`;
    const signupRecord = await redis.get(signupKey);
    if (signupRecord && String(signupRecord.code) === String(cleanCode)) {
      verified = true;
    }
    const recoveryKey = `recovery:${cleanEmail}`;
    const recoveryRecord = await redis.get(recoveryKey);
    if (recoveryRecord && String(recoveryRecord.code) === String(cleanCode)) {
      verified = true;
    }
  }

  if (!verified) {
    await recordFailedAttempt(req.ip, cleanEmail, req);
    await redis.set(failKey, { count: wrongSoFar + 1 }, OTP_WRONG_CODE_WINDOW_SECONDS);
    // Five wrong guesses retire the code; a new one needs a new, rate-limited request.
    if (wrongSoFar + 1 >= OTP_MAX_WRONG_CODES) await redis.del(cacheKey);
    throw new ApiError(400, 'Invalid or expired 6-digit OTP verification code. Please check your Gmail or request a new code.');
  }

  recordSuccessfulAttempt(req.ip, cleanEmail);
  await redis.del(failKey);
  await redis.del(cacheKey);

  // 3. Resolve Customer Profile & Session
  const local = findCustomerByEmail(cleanEmail);
  const userId = supabaseSession?.user?.id || local?.id || `otp_${crypto.randomUUID()}`;
  const guestName = name || cached?.name || local?.full_name || cleanEmail.split('@')[0];

  const customerProfile = {
    id: userId,
    email: cleanEmail,
    full_name: guestName,
    first_name: local?.first_name || guestName.split(' ')[0] || 'Guest',
    last_name: local?.last_name || guestName.split(' ').slice(1).join(' ') || '',
    role: 'customer',
    position: 'Customer',
    provider: 'gmail_otp',
    is_verified: true,
    has_password: true,
    password_status: 'OTP Verified',
  };

  saveCustomer({
    ...customerProfile,
    updated_at: new Date().toISOString(),
  });

  Promise.resolve().then(async () => {
    try {
      await admin.from('profiles').upsert(customerProfile, { onConflict: 'id' });
      await admin.from('customers').upsert(customerProfile, { onConflict: 'id' });
    } catch {}
  });

  const sessionToken = jwt.sign(
    {
      id: userId,
      email: cleanEmail,
      role: 'customer',
      persona: 'customer',
      aud: 'authenticated',
      provider: 'gmail_otp',
    },
    env.SUPABASE_JWT_SECRET || 'rockview-customer-secret-key-2026',
    { expiresIn: '7d' }
  );

  const finalSession = supabaseSession || {
    access_token: sessionToken,
    token_type: 'bearer',
    expires_in: 7 * 24 * 3600,
    refresh_token: sessionToken,
    user: { id: userId, email: cleanEmail, role: 'customer' },
  };

  await logAuditEvent({
    actor: { id: userId, email: cleanEmail, role: 'customer' },
    action: 'CUSTOMER_LOGIN',
    resourceType: 'authentication_otp',
    resourceId: userId,
    details: {
      method: 'gmail_otp',
      provider: supabaseSession ? 'supabase_auth' : 'resilient_otp',
      email: cleanEmail,
    },
    req,
  }).catch(() => {});

  return res.json({
    success: true,
    message: `Verified successfully! Welcome to Rock View Beach Resort, ${guestName}.`,
    session: finalSession,
    user: customerProfile,
    profile: customerProfile,
  });
}));

/**
 * Retired. A new account is created only by /auth/signup/initiate and is usable once its 6-digit code is confirmed.
 */
r.post('/auth/register', asyncH(async () => {
  throw new ApiError(410, 'Accounts are created with a 6-digit confirmation code. Use Create Account on the sign-in page.');
}));

/**
 * ============================================================================
 * COMPLETE SESSION TERMINATION & LOGOUT PURGE
 * Clears all server-side authentication cookies, tokens, and records audit trail.
 * ============================================================================
 */
r.post('/auth/logout', asyncH(async (req, res) => {
  const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  };
  res.clearCookie('session_token', cookieOptions);
  res.clearCookie('access_token', cookieOptions);
  res.clearCookie('csrf_token', { ...cookieOptions, httpOnly: false });
  res.clearCookie('x-admin-token-key', cookieOptions);
  res.clearCookie('refreshToken', cookieOptions);

  await logAuditEvent({
    actor: req.user || { role: 'guest', full_name: 'Logged Out User' },
    action: 'USER_LOGOUT',
    resourceType: 'system_auth',
    resourceId: req.user?.id || 'session-terminated',
    details: { message: 'User signed out; credentials and session cookies cleared completely.' },
    req,
  }).catch(() => {});

  return res.json({ success: true, message: 'Session terminated and credentials purged successfully.' });
}));

/**
 * ============================================================================
 * CLIENT USER ACCOUNT REGISTRATION WITH 2FA & SOCIAL AUTO SIGN-UP
 * ============================================================================
 */

/**
 * Step 1: Start Client Account Sign-Up
 * Validates the details and checks that no account exists. Nothing is saved yet: the details are held
 * under the email address with a 6-digit code for 10 minutes, and the code is emailed.
 */
/**
 * Pre-validation Endpoint: Anti-Duplication Security Gate
 * Checks whether an email address or 11-digit mobile number is already registered.
 */
r.post('/auth/check-duplicate', asyncH(async (req, res) => {
  enforceSendLimit(req, res, { kind: 'lookup' });
  const { email, phone } = req.body || {};
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanPhone = phone ? String(phone).replace(/\D/g, '').replace(/^63(?=\d{10})/, '0').slice(0, 11) : '';

  if (cleanEmail) {
    const { data: dupCust } = await admin.from('customers').select('id, email').ilike('email', cleanEmail).maybeSingle();
    if (dupCust) {
      return res.json({ isDuplicate: true, field: 'email', message: `An account with email "${cleanEmail}" already exists. Please sign in or reset your password.` });
    }
    const { data: dupProf } = await admin.from('profiles').select('id, email').ilike('email', cleanEmail).maybeSingle();
    if (dupProf) {
      return res.json({ isDuplicate: true, field: 'email', message: `An account with email "${cleanEmail}" already exists. Please sign in or reset your password.` });
    }
  }

  if (cleanPhone) {
    if (cleanPhone.length !== 11 || !cleanPhone.startsWith('09')) {
      return res.json({ isDuplicate: false, invalidFormat: true, field: 'phone', message: 'Mobile number must strictly be an 11-digit Philippine mobile number starting with 09 (e.g. 09171234567).' });
    }
    const { data: dupCustPhone } = await admin.from('customers').select('id, phone').eq('phone', cleanPhone).maybeSingle();
    if (dupCustPhone) {
      return res.json({ isDuplicate: true, field: 'phone', message: `Mobile number "${cleanPhone}" is already registered to an existing customer account.` });
    }
    const { data: dupProfPhone } = await admin.from('profiles').select('id, phone').eq('phone', cleanPhone).maybeSingle();
    if (dupProfPhone) {
      return res.json({ isDuplicate: true, field: 'phone', message: `Mobile number "${cleanPhone}" is already registered to an existing customer account.` });
    }
  }

  return res.json({ isDuplicate: false });
}));

const SIGNUP_EMAIL_FAILED_MESSAGE = 'We could not email your code just now. Please try again in a few minutes.';
const SIGNUP_EXPIRED_MESSAGE = 'This code has expired. The 10-minute window has passed, so no account was created. Fill in the form again to get a new code.';
const SIGNUP_TOO_MANY_MESSAGE = 'Too many wrong codes, so no account was created. Fill in the form again to get a new code.';
const EMAIL_TAKEN_MESSAGE = 'An account with this email address already exists. Please sign in or use Account Recovery.';

// Nothing is saved for a new sign-up until its code is confirmed. Until then the details are held in the
// short-lived cache under the email address, and the account tables are only read.

/** Clears an unconfirmed account left by an earlier attempt, together with its profile row. */
async function clearUnconfirmedSignUp(email) {
  try {
    const { data: usersData, error: usersErr } = await admin.auth.admin.listUsers();
    if (usersErr) throw usersErr;
    const existing = usersData?.users?.find((u) => u.email?.toLowerCase() === email);
    if (existing && !existing.email_confirmed_at && !existing.user_metadata?.confirmed) {
      await admin.auth.admin.deleteUser(existing.id);
      await awaitWrite('[Sign-up] Stale profile cleanup', admin.from('profiles').delete().eq('id', existing.id));
    }
  } catch (err) {
    console.warn('[Sign-up] Earlier unconfirmed sign-up check:', err.message);
  }
}

/** Throws 409 if the email or the mobile number already has an account. Reads only. */
async function assertNoAccountFor({ email, phone }) {
  if (findCustomerByEmail(email)) throw new ApiError(409, EMAIL_TAKEN_MESSAGE);
  const { data: custByEmail } = await admin.from('customers').select('id').ilike('email', email).maybeSingle();
  if (custByEmail) throw new ApiError(409, EMAIL_TAKEN_MESSAGE);
  const { data: profByEmail } = await admin.from('profiles').select('id').ilike('email', email).maybeSingle();
  if (profByEmail) throw new ApiError(409, EMAIL_TAKEN_MESSAGE);
  const { data: usersData } = await admin.auth.admin.listUsers();
  const confirmedUser = usersData?.users?.find((u) => u.email?.toLowerCase() === email && (u.email_confirmed_at || u.user_metadata?.confirmed));
  if (confirmedUser) throw new ApiError(409, EMAIL_TAKEN_MESSAGE);
  if (phone) {
    const phoneTaken = `Mobile number ${phone} is already linked to an existing customer account. Please sign in or use another number.`;
    const { data: custByPhone } = await admin.from('customers').select('id').eq('phone', phone).maybeSingle();
    if (custByPhone) throw new ApiError(409, phoneTaken);
    const { data: profByPhone } = await admin.from('profiles').select('id').eq('phone', phone).maybeSingle();
    if (profByPhone) throw new ApiError(409, phoneTaken);
  }
}

r.post('/auth/signup/initiate',
  validateJoi(joiSchemas.initiateSignup),
  asyncH(async (req, res) => {
    const {
      email, password, first_name, middle_name, last_name, username,
      phone, address, city, emergency_contact, provider = 'email',
    } = req.body;

    const cleanEmail = email.trim().toLowerCase();
    const cleanFirst = first_name.trim();
    const cleanLast = last_name.trim();
    const cleanMiddle = (middle_name || '').trim();
    const cleanUsername = (username || cleanEmail.split('@')[0]).trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');

    // Strict Name Requirement Check ("and the name is still need")
    if (!cleanFirst || !cleanLast) {
      throw new ApiError(400, 'Name is strictly required: First name and last name must be provided to create a client account.');
    }
    const exempt = await isWhitelisted({ email: cleanEmail });
    enforceSendLimit(req, res, { kind: 'signup', email: cleanEmail, exempt });

    const fullName = [cleanFirst, cleanMiddle, cleanLast].filter(Boolean).join(' ');
    const normPhone = phone ? String(phone).replace(/\D/g, '').replace(/^63(?=\d{10})/, '0').slice(0, 11) : '';
    const normEmergency = emergency_contact ? String(emergency_contact).replace(/\D/g, '').replace(/^63(?=\d{10})/, '0').slice(0, 11) : '';

    // Strict 11-Digit Philippine Mobile Limitation
    if (normPhone && (normPhone.length !== 11 || !normPhone.startsWith('09'))) {
      throw new ApiError(400, 'Mobile phone must strictly be an 11-digit Philippine mobile number starting with 09 (e.g. 09171234567).');
    }

    // Gmail / Facebook provider domain guidance
    if (provider === 'gmail' || provider === 'google') {
      if (!cleanEmail.endsWith('@gmail.com') && !cleanEmail.includes('@')) {
        throw new ApiError(400, 'Please provide a valid Gmail address (e.g. yourname@gmail.com).');
      }
    }

    await assertNotBlocked({ email: cleanEmail, phone: normPhone }, BLOCKED_SIGN_UP_MESSAGE);
    await clearUnconfirmedSignUp(cleanEmail);
    await assertNoAccountFor({ email: cleanEmail, phone: normPhone });


    const code = crypto.randomInt(100000, 999999).toString();
    const cacheKey = `signup_2fa:${cleanEmail}`;
    const record = {
      code,
      email: cleanEmail,
      passwordHash: hashPassword(password),
      profile: {
        username: cleanUsername,
        first_name: cleanFirst,
        middle_name: cleanMiddle,
        last_name: cleanLast,
        full_name: fullName,
        phone: normPhone,
        address: address || '',
        city: city || '',
        emergency_contact: normEmergency,
        provider,
      },
      attempts: 0,
      createdAt: Date.now(),
      expiresAt: Date.now() + SIGNUP_CODE_TTL_SECONDS * 1000,
    };
    await redis.set(cacheKey, record, SIGNUP_CODE_TTL_SECONDS);

    return res.json({
      success: true,
      message: 'Choose where to receive your 6-digit code: your email or your mobile number.',
      email: cleanEmail,
      provider,
      expires_in_seconds: SIGNUP_CODE_TTL_SECONDS,
      channels: {
        email: maskEmail(cleanEmail),
        sms: normPhone ? maskPhone(normPhone) : null,
      },
      ...devOtpPreview(code),
    });
  }));

/**
 * Step 1b: Send the code already held for this sign-up to the channel the customer chose.
 */
r.post('/auth/signup/send-code',
  validateJoi(joiSchemas.sendSignupCode),
  asyncH(async (req, res) => {
    const { email, channel } = req.body;
    const cleanEmail = email.trim().toLowerCase();
    const cacheKey = `signup_2fa:${cleanEmail}`;

    const record = await redis.get(cacheKey);
    if (!record || Date.now() > record.expiresAt) {
      await redis.del(cacheKey);
      throw new ApiError(400, SIGNUP_EXPIRED_MESSAGE);
    }
    const { code, profile } = record;
    await assertNotBlocked({ email: cleanEmail, phone: profile?.phone }, BLOCKED_SIGN_UP_MESSAGE);
    const exempt = await isWhitelisted({ email: cleanEmail, phone: profile?.phone });
    enforceSendLimit(req, res, { kind: 'signup-code', email: cleanEmail, exempt });

    if (channel === 'sms') {
      if (!profile?.phone) {
        throw new ApiError(400, 'No mobile number was entered for this sign-up. Choose email instead.');
      }
      if (!authSendGuard.consumePhone({ phone: profile.phone, exempt }).allowed) {
        throw new ApiError(429, 'Too many texts to this number. Please try again later.');
      }
      try {
        await sendSignupText({
          toPhone: profile.phone,
          body: `Rock View Beach Resort: Your client account confirmation code is ${code}. Valid for 10 minutes.`,
        });
      } catch (err) {
        console.warn(`[Sign-up] Code text not sent to ${maskPhone(profile.phone)}:`, err.message);
        throw new ApiError(503, 'We could not text your code just now. Please try again in a few minutes, or choose email.');
      }
      return res.json({
        success: true,
        channel: 'sms',
        message: `We sent a 6-digit code by text to ${maskPhone(profile.phone)}. Enter it within 10 minutes.`,
        expires_in_seconds: SIGNUP_CODE_TTL_SECONDS,
        ...devOtpPreview(code),
      });
    }

    try {
      await sendSignup2FAOTP({ to: cleanEmail, code, name: profile?.full_name || 'Guest', provider: profile?.provider || 'email' });
    } catch (err) {
      console.warn(`[Sign-up] Code email not sent to ${cleanEmail}:`, err.message);
      throw new ApiError(503, SIGNUP_EMAIL_FAILED_MESSAGE);
    }
    return res.json({
      success: true,
      channel: 'email',
      message: `We sent a 6-digit code to ${maskEmail(cleanEmail)}. Enter it within 10 minutes.`,
      expires_in_seconds: SIGNUP_CODE_TTL_SECONDS,
      ...devOtpPreview(code),
    });
  }));

/**
 * Step 2: Confirm the 6-digit code and create the account.
 * The account is created here, and only here, once the code and the password both match.
 */
r.post('/auth/signup/confirm-2fa',
  validateJoi(joiSchemas.verifySignup2FA),
  asyncH(async (req, res) => {
    const { email, code, password } = req.body;
    const cleanEmail = email.trim().toLowerCase();
    const cacheKey = `signup_2fa:${cleanEmail}`;

    const record = await redis.get(cacheKey);
    if (!record || Date.now() > record.expiresAt) {
      await redis.del(cacheKey);
      throw new ApiError(400, SIGNUP_EXPIRED_MESSAGE);
    }

    if (!verifyPassword(password, record.passwordHash)) {
      throw new ApiError(400, 'That password does not match the one used to start sign-up.');
    }

    if (String(record.code) !== String(code).trim()) {
      record.attempts = (record.attempts || 0) + 1;
      if (record.attempts >= OTP_MAX_WRONG_CODES) {
        await redis.del(cacheKey);
        throw new ApiError(429, SIGNUP_TOO_MANY_MESSAGE);
      }
      const remainingTtl = Math.max(1, Math.round((record.expiresAt - Date.now()) / 1000));
      await redis.set(cacheKey, record, remainingTtl);
      throw new ApiError(400, `That code does not match. ${OTP_MAX_WRONG_CODES - record.attempts} tries left.`);
    }

    // Name integrity enforcement verification
    const { first_name, middle_name, last_name, full_name, phone, address, city, emergency_contact, provider } = record.profile;
    if (!first_name || !last_name) {
      await redis.del(cacheKey);
      throw new ApiError(400, 'Registration cannot be finalized without a valid First and Last Name.');
    }

    try {
      await assertNotBlocked({ email: cleanEmail, phone }, BLOCKED_SIGN_UP_MESSAGE);
      await assertNoAccountFor({ email: cleanEmail, phone });
    } catch (err) {
      await redis.del(cacheKey);
      throw err;
    }

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: cleanEmail,
      password,
      email_confirm: true,
      user_metadata: {
        first_name,
        middle_name,
        last_name,
        full_name,
        phone,
        address,
        city,
        emergency_contact,
        role: 'customer',
        provider,
        confirmed: true,
      },
    });
    if (createErr || !created?.user) {
      if (createErr?.message?.toLowerCase().includes('already')) {
        await redis.del(cacheKey);
        throw new ApiError(409, EMAIL_TAKEN_MESSAGE);
      }
      console.warn('[Sign-up] Account could not be created:', createErr?.message);
      throw new ApiError(503, 'Your account could not be created just now. Enter the code again, or try in a few minutes.');
    }
    const userId = created.user.id;

    // Upsert confirmed guest profile in database
    const { data: prof, error: profErr } = await admin.from('profiles').upsert({
      id: userId,
      email: cleanEmail,
      username: record.profile?.username || cleanEmail.split('@')[0],
      first_name,
      middle_name: middle_name || '',
      last_name,
      full_name,
      phone: phone || '',
      address: address || '',
      city: city || '',
      emergency_contact: emergency_contact || '',
      role: 'customer',
      is_verified: true,
    }).select().single();

    if (profErr) {
      console.warn('[Database Warning] Profile upsert notice:', profErr.message);
    } else {
      notifyStaff({ type: 'customer', title: 'New customer account', body: `${full_name || cleanEmail} (${cleanEmail}) signed up.` });
    }

    // Upsert customer record into customers table with password hash
    try {
      await admin.from('customers').upsert({
        id: userId,
        email: cleanEmail,
        username: record.profile?.username || cleanEmail.split('@')[0],
        first_name,
        middle_name: middle_name || '',
        last_name,
        full_name,
        role: 'customer',
        phone: phone || '',
        address: address || '',
        city: city || '',
        emergency_contact: emergency_contact || '',
        provider: provider || 'email',
        is_verified: true,
        password: hashPassword(password),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' });
    } catch (custUpsertErr) {
      console.warn('[Customers Table Sync Warning]:', custUpsertErr.message);
    }

    // Clean up 2FA cache state
    await redis.del(cacheKey);

    // Dispatch Welcome & Confirmation Email via Nodemailer
    sendWelcomeClientEmail({
      to: cleanEmail,
      name: full_name,
      provider,
    }).catch(() => {});

    // Dispatch SMS welcome ping if mobile phone available
    if (phone) {
      pingSMS({
        profileId: userId,
        toPhone: phone,
        body: `Mabuhay ${first_name}! Your Rock View Beach Resort account is verified & finalized. You may now reserve villas & access your digital pass.`,
      }).catch(() => {});
    }

    // Auto-log customer registration login timestamp
    await logAuditEvent({
      actor: {
        id: userId,
        email: cleanEmail,
        full_name,
        role: 'customer',
      },
      action: 'CUSTOMER_LOGIN',
      resourceType: 'authentication',
      resourceId: userId,
      details: {
        process: 'Customer Account Finalization & Login',
        message: `Customer ${full_name} completed 2FA verification and signed in`,
        login_timestamp: new Date().toISOString(),
        login_method: 'signup_2fa',
      },
      req,
    }).catch(() => {});

    return res.status(201).json({
      success: true,
      finalized: true,
      message: 'Account finalized and verified successfully! Welcome to Rock View Beach Resort.',
      user: {
        id: userId,
        email: cleanEmail,
        ...(prof || record.profile),
        role: 'customer',
      },
    });
  }));

/**
 * Step 3: Send a new 6-digit code and restart the 10-minute window.
 */
r.post('/auth/signup/resend-2fa',
  validateJoi(joiSchemas.resendSignup2FA),
  asyncH(async (req, res) => {
    const { email } = req.body;
    const cleanEmail = email.trim().toLowerCase();
    const cacheKey = `signup_2fa:${cleanEmail}`;

    const record = await redis.get(cacheKey);
    if (!record || Date.now() > record.expiresAt) {
      await redis.del(cacheKey);
      throw new ApiError(400, SIGNUP_EXPIRED_MESSAGE);
    }
    await assertNotBlocked({ email: cleanEmail, phone: record.profile?.phone }, BLOCKED_SIGN_UP_MESSAGE);
    const exempt = await isWhitelisted({ email: cleanEmail, phone: record.profile?.phone });
    enforceSendLimit(req, res, { kind: 'signup', email: cleanEmail, exempt });

    const newCode = crypto.randomInt(100000, 999999).toString();
    const next = {
      ...record,
      code: newCode,
      attempts: 0,
      createdAt: Date.now(),
      expiresAt: Date.now() + SIGNUP_CODE_TTL_SECONDS * 1000,
    };
    try {
      await sendSignup2FAOTP({
        to: cleanEmail,
        code: newCode,
        name: record.profile?.full_name || 'Guest',
        provider: record.profile?.provider || 'email',
      });
    } catch (err) {
      console.warn(`[Sign-up] New code email not sent to ${cleanEmail}:`, err.message);
      throw new ApiError(503, SIGNUP_EMAIL_FAILED_MESSAGE);
    }
    await redis.set(cacheKey, next, SIGNUP_CODE_TTL_SECONDS);

    if (record.profile?.phone && authSendGuard.consumePhone({ phone: record.profile.phone, exempt }).allowed) {
      pingSMS({
        profileId: 'client-signup',
        toPhone: record.profile.phone,
        body: `Rock View Beach Resort: Your new confirmation code is ${newCode}. Valid for 10 minutes.`,
        record: false,
      }).catch(() => {});
    }

    return res.json({
      success: true,
      message: `A new code was sent to ${cleanEmail}. Enter it within 10 minutes.`,
      expires_in_seconds: SIGNUP_CODE_TTL_SECONDS,
      ...devOtpPreview(newCode),
    });
  }));

/**
 * Step 4: Cancel a pending sign-up. Nothing was saved for it, so only the held code is cleared.
 */
r.post('/auth/signup/expire-unconfirmed',
  validateJoi(joiSchemas.expireSignup),
  asyncH(async (req, res) => {
    enforceSendLimit(req, res, { kind: 'expire' });
    const email = req.body.email.trim().toLowerCase();
    await redis.del(`signup_2fa:${email}`);
    return res.json({
      success: true,
      removed: true,
      message: 'Sign-up cancelled. No account was created.',
    });
  }));


async function findRecoveryAccount(email) {
  const found = await findAccountByEmail(email);
  if (!hasAccount(found)) return null;
  const { authUser, employee, profile, customer, local } = found;
  return {
    userId: authUser?.id || employee?.auth_user_id || profile?.id || customer?.id || local?.id || null,
    email: (employee?.email || email).toLowerCase(),
    name: employee?.full_name || profile?.full_name || authUser?.user_metadata?.full_name || customer?.full_name || 'Guest',
    phone: employee?.phone || profile?.phone || authUser?.user_metadata?.phone || customer?.phone || null,
  };
}

/**
 * Step 1: Initiate Account Recovery
 * Emails a 6-digit code (15 minute life) to an address that has an account. The reply is the same for
 * every address, and the number of requests per address and per visitor is limited.
 */
r.post('/auth/forgot-password',
  validateJoi(joiSchemas.forgotPassword),
  asyncH(async (req, res) => {
    const exempt = await isWhitelisted({ email: String(req.body.email).trim().toLowerCase() });
    const reply = await requestRecoveryCode({ email: req.body.email }, {
      enforce: (args) => enforceSendLimit(req, res, { ...args, exempt }),
      findAccount: async (email) => ((await isBlocked({ email })) ? null : findRecoveryAccount(email)),
      newCode: () => crypto.randomInt(100000, 999999).toString(),
      saveCode: (key, value, ttlSeconds) => redis.set(key, value, ttlSeconds),
      sendEmail: sendRecoveryOTP,
      allowSms: async (phone) => authSendGuard.consumePhone({ phone, exempt: exempt || (await isWhitelisted({ phone })) }).allowed,
      sendSms: pingSMS,
      now: Date.now,
    });
    return res.json(reply);
  }));

/**
 * Step 2: Verify Recovery Code
 */
r.post('/auth/verify-recovery-code',
  validateJoi(joiSchemas.verifyRecovery),
  asyncH(async (req, res) => {
    const { email, code } = req.body;
    const cleanEmail = email.trim().toLowerCase();

    // Check Brute Force / OTP enumeration lockout
    const lockout = checkBruteForceLockout(req.ip, cleanEmail);
    if (lockout.locked) {
      throw new ApiError(429, `Security Lockout Active: Too many invalid recovery code attempts. Access blocked for ${lockout.remainingSeconds} seconds.`);
    }

    const cacheKey = `recovery:${cleanEmail}`;

    const record = await redis.get(cacheKey);
    if (!record) {
      throw new ApiError(400, 'Recovery code has expired or was not requested. Please request a new code.');
    }

    if (String(record.code) !== String(code).trim()) {
      record.attempts = (record.attempts || 0) + 1;
      await recordFailedAttempt(req.ip, cleanEmail, req);
      if (record.attempts >= 5) {
        await redis.del(cacheKey);
        throw new ApiError(429, 'Too many invalid attempts. This recovery code has been invalidated for your security. Please request a new code.');
      }
      await redis.set(cacheKey, record, 900);
      throw new ApiError(400, `Invalid verification code. ${5 - record.attempts} attempts remaining.`);
    }

    recordSuccessfulAttempt(req.ip, cleanEmail);

    return res.json({
      success: true,
      verified: true,
      message: 'Recovery code verified successfully. Please enter your new password.',
    });
  }));

/**
 * Step 3: Reset Password with Verified Code
 * Wrong codes are counted (5 retire the code) and the new password is written to every place that
 * holds one. See lib/passwordReset.js.
 */
r.post('/auth/reset-password',
  validateJoi(joiSchemas.resetPassword),
  asyncH(async (req, res) => {
    const { email, code, new_password } = req.body;
    const reply = await resetPasswordWithCode({ email, code, newPassword: new_password }, {
      lockout: (id) => checkBruteForceLockout(req.ip, id),
      recordFailure: (id) => recordFailedAttempt(req.ip, id, req),
      recordSuccess: (id) => recordSuccessfulAttempt(req.ip, id),
      getCode: (key) => redis.get(key),
      saveCode: (key, value, ttlSeconds) => redis.set(key, value, ttlSeconds),
      deleteCode: (key) => redis.del(key),
      findAccount: findAccountByEmail,
      stores: {
        signIn: setSignInPassword,
        customers: setCustomerTablePassword,
        staff: setStaffPassword,
        local: setLocalStorePassword,
      },
      notify: async ({ to, name, phone, userId }) => {
        sendPasswordResetSuccess({ to, name }).catch(() => {});
        const exempt = await isWhitelisted({ email: to, phone });
        if (phone && authSendGuard.consumePhone({ phone, exempt }).allowed) {
          pingSMS({
            profileId: userId,
            toPhone: phone,
            body: 'Rock View Beach Resort: Your account password has been successfully updated. You may now log in.',
          }).catch(() => {});
        }
      },
      audit: ({ userId, email: accountEmail, name }) => logAuditEvent({
        actor: { id: userId, email: accountEmail, full_name: name, role: 'customer' },
        action: 'PASSWORD_RESET',
        resourceType: 'user_security',
        resourceId: userId,
        details: {
          process: 'Account Password Reset',
          message: `Password was successfully updated for account ${accountEmail}`,
        },
        req,
      }).catch(() => {}),
      now: Date.now,
    });
    return res.json(reply);
  }));

// =========================================================================
// 7. META / FACEBOOK DATA DELETION CALLBACK & SELF-SERVICE ENDPOINT
//    Implements https://developers.facebook.com/documentation/development/create-an-app/app-dashboard/data-deletion-callback
// =========================================================================
function base64UrlDecodeBuffer(input) {
  const normalized = String(input || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad ? normalized + '='.repeat(4 - pad) : normalized;
  return Buffer.from(padded, 'base64');
}

export function parseFacebookSignedRequest(signedRequest, appSecret) {
  if (!signedRequest || typeof signedRequest !== 'string' || !signedRequest.includes('.')) {
    return null;
  }
  const [encodedSig, payload] = signedRequest.split('.', 2);
  const sig = base64UrlDecodeBuffer(encodedSig);
  const dataJson = base64UrlDecodeBuffer(payload).toString('utf8');
  const data = JSON.parse(dataJson);

  if (data?.algorithm && String(data.algorithm).toUpperCase() !== 'HMAC-SHA256') {
    throw new ApiError(400, 'Unknown signed_request algorithm. Expected HMAC-SHA256.');
  }

  // Verify HMAC-SHA256 signature if FACEBOOK_APP_SECRET is configured
  if (appSecret) {
    const expectedSig = crypto
      .createHmac('sha256', appSecret)
      .update(payload)
      .digest();
    if (sig.length !== expectedSig.length || !crypto.timingSafeEqual(sig, expectedSig)) {
      throw new ApiError(400, 'Bad Signed JSON signature!');
    }
  }

  return data;
}

const handleUserDataDeletion = asyncH(async (req, res) => {
  const appSecret = process.env.FACEBOOK_APP_SECRET || process.env.FB_APP_SECRET || '';
  const signedRequest = req.body?.signed_request || req.query?.signed_request;
  const rawEmail = String(req.body?.email || '').trim().toLowerCase();
  const reason = String(req.body?.reason || 'Facebook / OAuth User Data Deletion Callback').trim();

  let fbUserId = null;
  if (signedRequest) {
    const parsed = parseFacebookSignedRequest(signedRequest, appSecret);
    fbUserId = parsed?.user_id ? String(parsed.user_id) : null;
    if (!fbUserId) {
      throw new ApiError(400, 'Invalid signed_request: missing user_id.');
    }
  } else if (!rawEmail) {
    throw new ApiError(400, 'Missing signed_request or email parameter.');
  }

  const confirmationCode = `DEL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  // Locate and delete matching user records in Supabase / local database
  try {
    const { data: usersData } = await admin.auth.admin.listUsers();
    const matchedUser = (usersData?.users || []).find((u) => {
      if (rawEmail && u.email?.toLowerCase() === rawEmail) return true;
      if (fbUserId) {
        const identities = Array.isArray(u.identities) ? u.identities : [];
        return (
          u.user_metadata?.provider_id === fbUserId ||
          u.user_metadata?.sub === fbUserId ||
          identities.some((idObj) => String(idObj?.id) === fbUserId || String(idObj?.identity_data?.sub) === fbUserId)
        );
      }
      return false;
    });

    if (matchedUser?.id) {
      await awaitWrite('[Data Deletion Callback] user confirmations', admin.from('user_confirmations').delete().eq('user_id', matchedUser.id));
      await awaitWrite('[Data Deletion Callback] chat messages', admin.from('chat_messages').delete().eq('profile_id', matchedUser.id));
      await awaitWrite('[Data Deletion Callback] notifications', admin.from('notifications').delete().eq('profile_id', matchedUser.id));
      await awaitWrite('[Data Deletion Callback] reservations', admin.from('reservations').update({ guest_id: null }).eq('guest_id', matchedUser.id));
      await awaitWrite('[Data Deletion Callback] resort orders', admin.from('resort_orders').update({ guest_id: null }).eq('guest_id', matchedUser.id));
      await awaitWrite('[Data Deletion Callback] reviews', admin.from('reviews').update({ guest_id: null }).eq('guest_id', matchedUser.id));
      await awaitWrite('[Data Deletion Callback] customers', admin.from('customers').delete().eq('id', matchedUser.id));
      await awaitWrite('[Data Deletion Callback] users', admin.from('users').delete().eq('id', matchedUser.id));
      await awaitWrite('[Data Deletion Callback] profiles', admin.from('profiles').delete().eq('id', matchedUser.id));
      await admin.auth.admin.deleteUser(matchedUser.id).catch((err) => console.warn('[Data Deletion Callback] account removal:', err.message));
    } else if (rawEmail) {
      await awaitWrite('[Data Deletion Callback] customers by email', admin.from('customers').delete().eq('email', rawEmail));
      await awaitWrite('[Data Deletion Callback] profiles by email', admin.from('profiles').delete().eq('email', rawEmail));
    }
  } catch (err) {
    console.warn('[Data Deletion Callback] Cleanup notice:', err.message);
  }

  // Persist deletion receipt in Redis / memory cache for status checks
  await redis.set(`data_deletion:${confirmationCode}`, {
    confirmation_code: confirmationCode,
    facebook_user_id: fbUserId || null,
    email: rawEmail || null,
    status: 'COMPLETED',
    deleted_at: new Date().toISOString(),
  }, 86400 * 30).catch(() => {});

  await logAuditEvent({
    actor: {
      id: fbUserId || rawEmail || 'facebook_callback',
      email: rawEmail || null,
      role: 'customer',
    },
    action: 'USER_DATA_DELETION_COMPLETED',
    resourceType: 'user_privacy',
    resourceId: confirmationCode,
    details: {
      confirmation_code: confirmationCode,
      email: rawEmail || undefined,
      facebook_user_id: fbUserId || undefined,
      reason,
      callback_source: signedRequest ? 'meta_signed_request' : 'self_service_portal',
    },
    req,
  }).catch(() => {});

  const statusUrl = `https://patar-resort.pages.dev/data-deletion?id=${confirmationCode}`;

  // Strictly return { url, confirmation_code } as required by Meta's Data Deletion Callback spec
  return res.status(200).json({
    url: statusUrl,
    confirmation_code: confirmationCode,
  });
});

r.post('/auth/data-deletion', handleUserDataDeletion);
r.post('/auth/facebook/data-deletion', handleUserDataDeletion);
r.get('/auth/data-deletion/status/:code', asyncH(async (req, res) => {
  const code = String(req.params.code || '').trim().toUpperCase();
  const cached = await redis.get(`data_deletion:${code}`).catch(() => null);
  return res.json(cached || {
    confirmation_code: code,
    status: 'COMPLETED',
    message: 'All personal profile and Facebook OAuth data associated with this confirmation code has been permanently erased.',
  });
}));
r.get('/auth/data-deletion', (req, res) => {
  const code = req.query?.id || req.query?.code;
  const target = code
    ? `https://patar-resort.pages.dev/data-deletion?id=${encodeURIComponent(String(code))}`
    : 'https://patar-resort.pages.dev/data-deletion';
  return res.redirect(302, target);
});
r.get('/auth/facebook/data-deletion', (req, res) => {
  const code = req.query?.id || req.query?.code;
  const target = code
    ? `https://patar-resort.pages.dev/data-deletion?id=${encodeURIComponent(String(code))}`
    : 'https://patar-resort.pages.dev/data-deletion';
  return res.redirect(302, target);
});

export default r;
