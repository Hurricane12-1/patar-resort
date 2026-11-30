// The server address comes from build settings, so it can arrive with stray spaces, quotes, trailing
// slashes, or without a scheme (a bare tunnel host). This turns any of those into a clean origin.
export function normalizeServerAddress(value: unknown): string {
  const cleaned = String(value ?? '').trim().replace(/^["']+|["']+$/g, '').replace(/\/+$/, '');
  if (!cleaned) return '';
  const withScheme = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  try {
    const url = new URL(withScheme);
    return `${url.protocol}//${url.host}`;
  } catch {
    console.warn('[Server address] The configured address is not a valid web address, so it is ignored.');
    return '';
  }
}
