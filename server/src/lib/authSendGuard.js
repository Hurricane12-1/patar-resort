import { ApiError } from '../middleware/errors.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Limits per kind of request. "address" counts one email address, "ip" counts one visitor, and
// "cooldownMs" is the shortest gap between two messages to the same address. The sign-up form lets a
// guest ask for a new code every 30 seconds, so its cooldown stays under that.
export const SEND_POLICIES = {
  recovery: { sendsMail: true, address: { max: 3, windowMs: 15 * MINUTE }, cooldownMs: 60 * SECOND, ip: { max: 10, windowMs: HOUR } },
  signup: { sendsMail: true, address: { max: 4, windowMs: 15 * MINUTE }, cooldownMs: 25 * SECOND, ip: { max: 15, windowMs: HOUR } },
  'signup-code': { sendsMail: true, address: { max: 6, windowMs: 15 * MINUTE }, cooldownMs: 25 * SECOND, ip: { max: 20, windowMs: HOUR } },
  'login-code': { sendsMail: true, address: { max: 4, windowMs: 15 * MINUTE }, cooldownMs: 25 * SECOND, ip: { max: 15, windowMs: HOUR } },
  register: { address: { max: 3, windowMs: 15 * MINUTE }, ip: { max: 8, windowMs: HOUR } },
  expire: { ip: { max: 20, windowMs: HOUR } },
  lookup: { ip: { max: 40, windowMs: 10 * MINUTE } },
};

// Applied on top of the per-kind limits to every kind that sends mail, so mixing kinds does not add up
// to more mail. The global caps keep the resort's mail account under its provider's daily limit.
export const SHARED_LIMITS = {
  address: { max: 6, windowMs: 15 * MINUTE },
  ip: { max: 25, windowMs: HOUR },
  global: [{ max: 120, windowMs: HOUR }, { max: 400, windowMs: DAY }],
};

export const PHONE_LIMIT = { max: 3, windowMs: HOUR };

// Gmail ignores dots and "+tags", so a.b+1@gmail.com and ab@gmail.com are one mailbox.
export function normalizeEmailKey(email) {
  const clean = String(email || '').trim().toLowerCase();
  const at = clean.lastIndexOf('@');
  if (at < 1) return clean;
  let local = clean.slice(0, at).split('+')[0];
  let domain = clean.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return `${local}@${domain}`;
}

// 09171234567 and +639171234567 are the same phone.
export function normalizePhoneKey(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function createAuthSendGuard({
  now = Date.now,
  policies = SEND_POLICIES,
  shared = SHARED_LIMITS,
  phoneLimit = PHONE_LIMIT,
  maxKeys = 20000,
} = {}) {
  const hits = new Map();

  const recent = (key, windowMs, at) => (hits.get(key) || []).filter((t) => at - t < windowMs);

  // Milliseconds until one more event would fit inside the rule, or 0 when it already fits.
  const waitForRule = (key, rule, at) => {
    const times = recent(key, rule.windowMs, at);
    if (times.length < rule.max) return 0;
    return times[times.length - rule.max] + rule.windowMs - at;
  };

  const waitForCooldown = (key, cooldownMs, at) => {
    const times = hits.get(key) || [];
    const last = times[times.length - 1];
    return last !== undefined && at - last < cooldownMs ? last + cooldownMs - at : 0;
  };

  const record = (key, windowMs, at) => {
    const times = recent(key, windowMs, at);
    times.push(at);
    hits.delete(key);
    hits.set(key, times);
    while (hits.size > maxKeys) hits.delete(hits.keys().next().value);
  };

  const verdictFor = (blocks) => {
    const worst = blocks.reduce((a, b) => (b.retryMs > a.retryMs ? b : a));
    return { allowed: false, reason: worst.reason, retryAfterSeconds: Math.max(1, Math.ceil(worst.retryMs / SECOND)) };
  };

  // Exempt senders skip the per-address, per-visitor and cooldown limits. The resort-wide caps still apply.
  function consume({ kind, email = '', ip = '', at = now(), exempt = false }) {
    const policy = policies[kind];
    if (!policy) throw new Error(`Unknown message kind: ${kind}`);
    const address = normalizeEmailKey(email);
    const limited = !exempt;

    const rules = [];
    if (limited && policy.address && address) rules.push({ key: `a:${kind}:${address}`, rule: policy.address, reason: 'address' });
    if (limited && policy.ip && ip) rules.push({ key: `i:${kind}:${ip}`, rule: policy.ip, reason: 'ip' });
    if (policy.sendsMail) {
      if (limited && address) rules.push({ key: `a:*:${address}`, rule: shared.address, reason: 'address' });
      if (limited && ip) rules.push({ key: `i:*:${ip}`, rule: shared.ip, reason: 'ip' });
      shared.global.forEach((rule, i) => rules.push({ key: `g:${i}`, rule, reason: 'global' }));
    }

    const blocks = [];
    if (limited && policy.cooldownMs && address) {
      const wait = waitForCooldown(`a:${kind}:${address}`, policy.cooldownMs, at);
      if (wait > 0) blocks.push({ reason: 'cooldown', retryMs: wait });
    }
    for (const { key, rule, reason } of rules) {
      const wait = waitForRule(key, rule, at);
      if (wait > 0) blocks.push({ reason, retryMs: wait });
    }
    if (blocks.length) return verdictFor(blocks);

    for (const { key, rule } of rules) record(key, rule.windowMs, at);
    return { allowed: true };
  }

  // Text messages cost money and reach a third person, so they get their own cap per phone number.
  function consumePhone({ phone, at = now(), exempt = false }) {
    const key = normalizePhoneKey(phone);
    if (!key) return { allowed: false, reason: 'no-phone', retryAfterSeconds: 0 };
    if (exempt) return { allowed: true };
    const wait = waitForRule(`p:${key}`, phoneLimit, at);
    if (wait > 0) return verdictFor([{ reason: 'phone', retryMs: wait }]);
    record(`p:${key}`, phoneLimit.windowMs, at);
    return { allowed: true };
  }

  function sweep(at = now()) {
    for (const [key, times] of hits) {
      if (!times.length || at - times[times.length - 1] > DAY) hits.delete(key);
    }
  }

  return { consume, consumePhone, sweep, reset: () => hits.clear(), size: () => hits.size };
}

export function sendLimitMessage({ reason, retryAfterSeconds }) {
  const minutes = Math.ceil(retryAfterSeconds / 60);
  const wait = retryAfterSeconds < 90 ? `${retryAfterSeconds} seconds` : `${minutes} minutes`;
  if (reason === 'cooldown') return `Please wait ${wait} before asking for another code.`;
  if (reason === 'global') return `We cannot send codes right now. Try again in ${wait}.`;
  return `Too many requests. Try again in ${wait}.`;
}

export const authSendGuard = createAuthSendGuard();
setInterval(() => authSendGuard.sweep(), 10 * MINUTE).unref();

// Express sets req.ip from the proxy's own X-Forwarded-For entry (trust proxy is on), so a sender cannot
// pick their own address by writing that header.
export function requestIp(req) {
  return String(req?.ip || req?.socket?.remoteAddress || '').replace(/^::ffff:/, '') || 'unknown';
}

export function enforceSendLimit(req, res, { kind, email, exempt = false }) {
  const verdict = authSendGuard.consume({ kind, email, ip: requestIp(req), exempt });
  if (verdict.allowed) return;
  res.set('Retry-After', String(verdict.retryAfterSeconds));
  throw new ApiError(429, sendLimitMessage(verdict), {
    code: 'SEND_LIMIT',
    details: { retry_after_seconds: verdict.retryAfterSeconds },
  });
}
