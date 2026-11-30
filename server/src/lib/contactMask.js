export function maskEmail(email) {
  const [name = '', domain = ''] = String(email || '').split('@');
  const shown = name.slice(0, 2);
  return `${shown}${'*'.repeat(Math.max(name.length - shown.length, 3))}@${domain}`;
}

export function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return `${digits.slice(0, 4)}${'*'.repeat(Math.max(digits.length - 6, 3))}${digits.slice(-2)}`;
}
