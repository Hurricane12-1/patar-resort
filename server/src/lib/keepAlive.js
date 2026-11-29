// Render sleeps a free service after 15 minutes without traffic. Ping every 10 minutes to stay inside that window.
const KEEP_ALIVE_INTERVAL_MS = 10 * 60 * 1000;
const PING_TIMEOUT_MS = 15 * 1000;

export function startKeepAlive({
  baseUrl,
  intervalMs = KEEP_ALIVE_INTERVAL_MS,
  fetchImpl = fetch,
  log = console,
} = {}) {
  if (!baseUrl) {
    log.warn('[keep-alive] RENDER_EXTERNAL_URL is not set, so this service will not be pinged.');
    return null;
  }

  const ping = async () => {
    try {
      const response = await fetchImpl(new URL('/health', baseUrl), {
        signal: AbortSignal.timeout(PING_TIMEOUT_MS),
      });
      await response.text();
      if (!response.ok) log.warn(`[keep-alive] Health check returned HTTP ${response.status}.`);
    } catch (err) {
      log.warn(`[keep-alive] Ping failed: ${err.message}`);
    }
  };

  const timer = setInterval(ping, intervalMs);
  timer.unref();
  log.info(`[keep-alive] Pinging ${baseUrl} every ${Math.round(intervalMs / 60000)} minutes.`);
  return { ping, timer };
}
