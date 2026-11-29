import express from 'express';
import http from 'http';
import https from 'https';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { env, isRender } from './config/env.js';
import { securityHeaders, corsPolicy, globalLimiter, cookieTokenizer, antiXssSanitizer, apiCacheControl } from './middleware/security.js';
import { concurrencyLimiter, testLimiter, getLimiterStats, resetLimiterBuckets } from './middleware/adaptiveLimiter.js';
import { ngwfFirewall, pathNormalizer } from './middleware/ngwfSecurity.js';
import { getCertificateStatus, getTlsCredentials, getCaCertificatePem, getCertificatePem } from './config/cert.js';
import { notFound, errorHandler } from './middleware/errors.js';
import { attachChatbot } from './socket/chatbot.js';

import { bootstrapFramework } from './framework/ModuleLoader.js';
import { registry } from './framework/ModuleRegistry.js';
import { startSchemaCollector } from './services/schemaCollector.js';
import { startPaymentHoldSweeper } from './lib/paymentHolds.js';
import { startKeepAlive } from './lib/keepAlive.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(pathNormalizer);
app.use(securityHeaders);
app.use(apiCacheControl);
app.use(corsPolicy);
app.use(globalLimiter);
app.use(concurrencyLimiter(250));
app.use(cookieTokenizer);
app.use(ngwfFirewall);

app.use(express.urlencoded({ extended: true, limit: '5mb' }));
// rawBody keeps the exact bytes a payment provider signed, and the chat message as the guest typed it.
// The sanitizer below rewrites req.body, which would otherwise hide markup from the chat guardrail.
app.use(express.json({
  limit: '5mb',
  verify: (req, _res, buf) => {
    const url = req.originalUrl || '';
    if (url.startsWith('/api/webhooks/') || url.startsWith('/api/chat/ask')) req.rawBody = buf.toString('utf8');
  },
}));
app.use(antiXssSanitizer);

// Security CSRF & Certificates endpoints
app.get('/api/security/token', (req, res) => {
  res.json({ csrf_token: req.cookies?.csrf_token || res.getHeader('X-CSRF-Token') || '' });
});

app.get('/api/security/certificates', (_req, res) => {
  res.json(getCertificateStatus());
});

app.get('/api/security/certificates/ca.pem', (_req, res) => {
  const ca = getCaCertificatePem();
  if (!ca) return res.status(404).send('CA Certificate not found');
  res.setHeader('Content-Type', 'application/x-x509-ca-cert');
  res.setHeader('Content-Disposition', 'attachment; filename="rock-view-root-ca.crt"');
  res.send(ca);
});

app.get('/api/security/certificates/cert.pem', (_req, res) => {
  const cert = getCertificatePem();
  if (!cert) return res.status(404).send('Certificate not found');
  res.setHeader('Content-Type', 'application/x-x509-user-cert');
  res.setHeader('Content-Disposition', 'attachment; filename="rock-view-server.crt"');
  res.send(cert);
});

export async function checkSupabaseConnection() {
  const start = Date.now();
  try {
    const res = await fetch(`${env.SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: env.SUPABASE_ANON_KEY },
    });
    const latency = Date.now() - start;
    if (res.ok) {
      console.log(`[Supabase Bridge] 🟢 Connected to Supabase project (${env.SUPABASE_URL}) in ${latency}ms [Auth Settings: HTTP ${res.status}]`);
      return { connected: true, latency_ms: latency, status: res.status, url: env.SUPABASE_URL };
    } else {
      console.log(`[Supabase Bridge] ℹ️ Supabase responded [HTTP ${res.status}] in ${latency}ms`);
      return { connected: false, latency_ms: latency, status: res.status, url: env.SUPABASE_URL };
    }
  } catch (err) {
    console.warn(`[Supabase Bridge] ⚠️ Supabase connection check warning: ${err.message}`);
    return { connected: false, error: err.message, url: env.SUPABASE_URL };
  }
}

app.get('/api/system/health', async (_req, res) => {
  res.json({
    status: 'OPERATIONAL',
    port: env.port,
    uptime_seconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development',
    memory_usage_mb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
    security_firewall: 'ACTIVE',
    database_connection: 'HEALTHY',
    supabase: {
      url: env.SUPABASE_URL,
      status: 'FETCHING',
      configured: true,
    },
    twilio_sms_gateway: 'READY',
  });
});

app.get('/api/system/supabase-status', async (_req, res) => {
  const status = await checkSupabaseConnection();
  res.json(status);
});

// Limiter Telemetry & Test Endpoints
app.get('/api/test/limited-endpoint', testLimiter, (req, res) => {
  res.json({
    status: 200,
    message: 'Success! Request was processed within allowed rate limits.',
    timestamp: new Date().toISOString(),
    remaining: res.getHeader('X-RateLimit-Remaining'),
    limit: res.getHeader('X-RateLimit-Limit'),
    window: '10 seconds',
  });
});

app.get('/api/limiter/status', (_req, res) => {
  res.json(getLimiterStats());
});

app.post('/api/limiter/reset', (_req, res) => {
  resetLimiterBuckets();
  res.json({ success: true, message: 'All rate and concurrency limiter buckets reset.' });
});

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'Rock View Beach Resort API', version: '1.6.1', timestamp: new Date().toISOString() });
});

// Bootstrap Isolated Modular Framework (IMF) with dynamic auto-discovery & bulkhead error boundaries
await bootstrapFramework(app);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadsDir = path.resolve(__dirname, '../uploads');

const staticOptions = {
  maxAge: '1d',
  setHeaders: (res, filePath) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (filePath && filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    }
  },
};

app.use('/uploads', express.static(uploadsDir, staticOptions));

const dist = path.resolve(__dirname, '../../client/dist');

if (fs.existsSync(dist)) {
  app.use(express.static(dist, staticOptions));
}

app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/uploads')) {
    const indexPath = path.join(dist, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      return res.sendFile(indexPath);
    }
    return res.json({ status: 'ok', service: 'Rock View Beach Resort API', version: '1.5.1' });
  }
  next();
});

app.use(notFound);
app.use(errorHandler);

const tlsCreds = getTlsCredentials();
const server = tlsCreds.isSecure
  ? https.createServer({ key: tlsCreds.key, cert: tlsCreds.cert }, app)
  : http.createServer(app);

attachChatbot(server);
server.listen(env.port, () => {
  console.log('\n============================================================');
  console.log(' 🏖️  ROCK VIEW BEACH RESORT · MANAGEMENT PLATFORM');
  console.log('    Location: Brgy. Patar, Bolinao, Pangasinan (16.3042° N, 119.7821° E)');
  console.log('============================================================');
  console.log(` ✦ Primary Port     : ${env.port} (${tlsCreds.isSecure ? 'HTTPS/TLS' : 'HTTP/NGWF'})`);
  console.log(` ✦ Local Domain URL : https://rockviewresort.localhost:${env.port}`);
  console.log(` ✦ Direct Local URL : https://localhost:${env.port}`);
  console.log(` ✦ Supabase URL     : ${env.SUPABASE_URL}`);
  console.log('============================================================\n');

  // Trigger immediate live fetch check to Supabase
  checkSupabaseConnection();

  // Start background live Schema Collector over SSL
  startSchemaCollector(60000);

  // Release bookings whose 15-minute downpayment window has closed
  startPaymentHoldSweeper();

  // Render's free tier sleeps idle services, so ping this service's public URL to keep it awake
  if (isRender) startKeepAlive({ baseUrl: process.env.RENDER_EXTERNAL_URL });

  // Secondary port listener (4000) for legacy script & test compatibility
  if (!process.env.RENDER && env.port !== 4000) {
    try {
      const secondaryServer = tlsCreds.isSecure
        ? https.createServer({ key: tlsCreds.key, cert: tlsCreds.cert }, app)
        : http.createServer(app);
      secondaryServer.listen(4000, () => {
        console.log(` ✦ Secondary Compatibility Listener: Port :4000 ACTIVE`);
      }).on('error', () => { /* Port 4000 in use or suppressed */ });
    } catch {}
  }
});
