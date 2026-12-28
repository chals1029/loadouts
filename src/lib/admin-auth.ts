import { createHash, timingSafeEqual } from 'node:crypto';
import { getClientIp, tooManyRequests } from './rate-limit';
import { consumeDurableRateLimit } from './store';

const devKey = 'codm-admin-dev';
const loopbackHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]+)?$/i;
const maxFailedAttempts = 5;
const lockoutWindowMs = 10 * 60 * 1000;

export async function authorizeAdmin(
  request: Request
): Promise<Response | { usingDevFallbackKey: boolean }> {
  const ipHash = createHash('sha256').update(getClientIp(request.headers)).digest('hex');
  const bucketKey = `admin:${ipHash}`;

  const configured = process.env.ADMIN_SECRET_KEY?.trim();
  const allowDevKey = process.env.NODE_ENV !== 'production' &&
    loopbackHost.test(request.headers.get('host') ?? '');
  const expected = configured || (allowDevKey ? devKey : undefined);
  const provided = request.headers.get('x-admin-key')?.trim();

  let keyMatches = false;
  if (expected && provided && (allowDevKey || expected !== devKey)) {
    const expectedHash = createHash('sha256').update(expected).digest();
    const providedHash = createHash('sha256').update(provided).digest();
    keyMatches = timingSafeEqual(expectedHash, providedHash);
  }

  if (keyMatches) {
    const limit = await consumeDurableRateLimit(bucketKey, maxFailedAttempts, lockoutWindowMs, {
      consume: false,
    });
    if (!limit.allowed) {
      return tooManyRequests('Too many failed admin attempts.', limit.retryAfterSeconds);
    }
    return { usingDevFallbackKey: !configured };
  }

  // Atomically consume failed attempt: concurrent 6th+ failures see hits >= 5 under row lock -> 429.
  const limit = await consumeDurableRateLimit(bucketKey, maxFailedAttempts, lockoutWindowMs, {
    consume: true,
  });
  if (!limit.allowed) {
    return tooManyRequests('Too many failed admin attempts.', limit.retryAfterSeconds);
  }
  return Response.json({ error: 'Unauthorized admin key.' }, { status: 401 });
}
