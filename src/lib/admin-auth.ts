import { createHash, timingSafeEqual } from 'node:crypto';
import { checkRateLimit, getClientIp, tooManyRequests } from './rate-limit';

const devKey = 'codm-admin-dev';
const loopbackHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]+)?$/i;
const maxFailedAttempts = 5;
const lockoutWindowMs = 10 * 60 * 1000;

export function authorizeAdmin(request: Request): Response | { usingDevFallbackKey: boolean } {
  const ipHash = createHash('sha256').update(getClientIp(request.headers)).digest('hex');
  const bucketKey = `admin:${ipHash}`;
  const limit = checkRateLimit(bucketKey, maxFailedAttempts, lockoutWindowMs, { consume: false });
  if (!limit.allowed) {
    return tooManyRequests('Too many failed admin attempts.', limit.retryAfterSeconds);
  }

  const configured = process.env.ADMIN_SECRET_KEY?.trim();
  const allowDevKey = process.env.NODE_ENV !== 'production' &&
    loopbackHost.test(request.headers.get('host') ?? '');
  const expected = configured || (allowDevKey ? devKey : undefined);
  const provided = request.headers.get('x-admin-key')?.trim();
  if (expected && provided && (allowDevKey || expected !== devKey)) {
    const expectedHash = createHash('sha256').update(expected).digest();
    const providedHash = createHash('sha256').update(provided).digest();
    if (timingSafeEqual(expectedHash, providedHash)) {
      return { usingDevFallbackKey: !configured };
    }
  }

  checkRateLimit(bucketKey, maxFailedAttempts, lockoutWindowMs);
  return Response.json({ error: 'Unauthorized admin key.' }, { status: 401 });
}
