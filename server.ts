import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Ephemeral per-boot HMAC pepper for constant-time env password verification
const RUNTIME_PEPPER = process.env.SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RATE_LIMIT_MAX_ATTEMPTS = 10;
const MIN_SETUP_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 256;

interface SessionRecord {
  expiresAt: number;
}

interface RateLimitBucket {
  failedAttempts: number;
  resetAt: number;
}

interface ClaimedCredential {
  salt: Buffer;
  hash: Buffer;
}

const activeSessions = new Map<string, SessionRecord>();
const loginRateLimits = new Map<string, RateLimitBucket>();

// Fallback in-memory scrypt credential claimed on first run ONLY when APP_PASSWORD is unset.
// Whenever process.env.APP_PASSWORD is configured, it always overrides this fallback.
let claimedCredential: ClaimedCredential | null = null;

function getConfiguredEnvPassword(): string {
  return (process.env.APP_PASSWORD ?? '').trim();
}

function getAuthMode(): 'env' | 'claimed' | 'setup' {
  if (getConfiguredEnvPassword().length > 0) return 'env';
  if (claimedCredential !== null) return 'claimed';
  return 'setup';
}

function timingSafeComparePassword(candidate: string, expected: string): boolean {
  const candidateDigest = crypto
    .createHmac('sha256', RUNTIME_PEPPER)
    .update(candidate, 'utf8')
    .digest();
  const expectedDigest = crypto
    .createHmac('sha256', RUNTIME_PEPPER)
    .update(expected, 'utf8')
    .digest();
  return crypto.timingSafeEqual(candidateDigest, expectedDigest);
}

function verifyPassword(candidate: string): boolean {
  const envPassword = getConfiguredEnvPassword();
  if (envPassword.length > 0) {
    return timingSafeComparePassword(candidate, envPassword);
  }
  if (claimedCredential !== null) {
    const derived = crypto.scryptSync(candidate, claimedCredential.salt, 64);
    return crypto.timingSafeEqual(derived, claimedCredential.hash);
  }
  return false;
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [token, record] of activeSessions.entries()) {
    if (record.expiresAt <= now) {
      activeSessions.delete(token);
    }
  }
}

function createSession(): string {
  pruneExpiredSessions();
  if (activeSessions.size >= 1000) {
    const oldestKey = activeSessions.keys().next().value;
    if (oldestKey) activeSessions.delete(oldestKey);
  }
  const token = crypto.randomBytes(32).toString('hex');
  activeSessions.set(token, { expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

function isTokenValid(token: string | null): boolean {
  if (!token) return false;
  const record = activeSessions.get(token);
  if (!record) return false;
  if (record.expiresAt <= Date.now()) {
    activeSessions.delete(token);
    return false;
  }
  // Sliding expiration refresh on verified status checks
  record.expiresAt = Date.now() + SESSION_TTL_MS;
  return true;
}

function getClientKey(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

function checkRateLimit(clientKey: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const bucket = loginRateLimits.get(clientKey);
  if (!bucket || bucket.resetAt <= now) {
    if (bucket) loginRateLimits.delete(clientKey);
    return { allowed: true, retryAfterSec: 0 };
  }
  if (bucket.failedAttempts >= RATE_LIMIT_MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordFailedAttempt(clientKey: string): void {
  const now = Date.now();
  if (loginRateLimits.size >= 5000) {
    for (const [k, b] of loginRateLimits.entries()) {
      if (b.resetAt <= now) loginRateLimits.delete(k);
    }
  }
  const bucket = loginRateLimits.get(clientKey);
  if (!bucket || bucket.resetAt <= now) {
    loginRateLimits.set(clientKey, {
      failedAttempts: 1,
      resetAt: now + RATE_LIMIT_WINDOW_MS,
    });
    return;
  }
  bucket.failedAttempts += 1;
}

function clearFailedAttempts(clientKey: string): void {
  loginRateLimits.delete(clientKey);
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4kb' }));

  // Prevent browsers or proxies from caching auth API responses
  app.use('/api/auth', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Check whether password protection is configured and whether current Bearer token is valid
  app.get('/api/auth/status', (req: Request, res: Response) => {
    const mode = getAuthMode();
    const token = extractBearerToken(req);
    const authenticated = mode !== 'setup' && isTokenValid(token);
    res.json({
      configured: mode !== 'setup',
      mode,
      authenticated,
    });
  });

  // One-time first-run password claim route (only active when APP_PASSWORD env var is unset)
  app.post('/api/auth/setup', (req: Request, res: Response) => {
    if (getAuthMode() !== 'setup') {
      res.status(409).json({
        error: 'A workspace password is already configured.',
      });
      return;
    }

    const rawPassword = req.body?.password;
    if (typeof rawPassword !== 'string') {
      res.status(400).json({ error: 'Password must be a text string.' });
      return;
    }

    const password = rawPassword.trim();
    if (password.length < MIN_SETUP_PASSWORD_LENGTH) {
      res.status(400).json({
        error: `Password must be at least ${MIN_SETUP_PASSWORD_LENGTH} characters.`,
      });
      return;
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      res.status(400).json({ error: 'Password is too long.' });
      return;
    }

    const salt = crypto.randomBytes(16);
    const hash = crypto.scryptSync(password, salt, 64);
    claimedCredential = { salt, hash };

    const token = createSession();
    res.status(201).json({
      token,
      mode: 'claimed',
    });
  });

  // Verify password against APP_PASSWORD (or claimed first-run hash) and issue Bearer token
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const mode = getAuthMode();
    if (mode === 'setup') {
      res.status(409).json({
        error: 'No workspace password is configured yet. Complete initial setup first.',
      });
      return;
    }

    const clientKey = getClientKey(req);
    const limit = checkRateLimit(clientKey);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec));
      res.status(429).json({
        error: `Too many failed attempts. Try again in ${Math.ceil(limit.retryAfterSec / 60)} minute(s).`,
      });
      return;
    }

    const rawPassword = req.body?.password;
    if (
      typeof rawPassword !== 'string' ||
      rawPassword.length === 0 ||
      rawPassword.length > MAX_PASSWORD_LENGTH
    ) {
      res.status(400).json({ error: 'Please enter a valid password.' });
      return;
    }

    const ok = verifyPassword(rawPassword);
    if (!ok) {
      recordFailedAttempt(clientKey);
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }

    clearFailedAttempts(clientKey);
    const token = createSession();
    res.json({
      token,
      mode,
    });
  });

  // Revoke active Bearer token
  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) {
      activeSessions.delete(token);
    }
    res.json({ ok: true });
  });

  // Unknown API routes return clean JSON 404
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found.' });
  });

  if (IS_PRODUCTION) {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');

    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(indexHtmlPath)) {
        res.sendFile(indexHtmlPath);
      } else {
        res.status(503).send('Application bundle not built. Run npm run build first.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    const modeLabel = getConfiguredEnvPassword().length > 0
      ? 'APP_PASSWORD env var'
      : 'first-run setup pending (set APP_PASSWORD env var for production)';
    console.log(`RingCut 2D server running on http://0.0.0.0:${PORT} [auth: ${modeLabel}]`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RingCut 2D server:', err);
  process.exit(1);
});
