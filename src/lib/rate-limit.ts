import { isIP } from 'node:net';
import { isRecord } from './types';

interface Bucket {
  count: number;
  resetAt: number;
}

const maxBuckets = 10_000;
const shared = globalThis as typeof globalThis & {
  codmRateLimits?: { buckets: Map<string, Bucket>; nextSweep: number };
};
const state = shared.codmRateLimits ??= { buckets: new Map(), nextSweep: 0 };

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  { consume = true }: { consume?: boolean } = {}
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();
  const { buckets } = state;
  if (now >= state.nextSweep) {
    for (const [bucketKey, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(bucketKey);
    }
    state.nextSweep = now + 30_000;
  }

  const existing = buckets.get(key);
  if (!existing && buckets.size >= maxBuckets) {
    return { allowed: false, remaining: 0, retryAfterSeconds: 30 };
  }

  const bucket = existing && existing.resetAt > now
    ? existing
    : { count: 0, resetAt: now + windowMs };
  if (bucket.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000),
    };
  }

  if (consume) {
    bucket.count += 1;
    if (bucket !== existing) buckets.set(key, bucket);
  }
  return { allowed: true, remaining: limit - bucket.count, retryAfterSeconds: 0 };
}

export function checkRateLimitPair(
  first: { key: string; limit: number; windowMs: number },
  second: { key: string; limit: number; windowMs: number }
): { allowed: boolean; blockedBucket: 0 | 1 | 2; remaining: number; retryAfterSeconds: number } {
  if (first.key === second.key) {
    return { allowed: false, blockedBucket: 1, remaining: 0, retryAfterSeconds: 1 };
  }
  const secondCheck = checkRateLimit(second.key, second.limit, second.windowMs, { consume: false });
  if (!secondCheck.allowed) {
    return { allowed: false, blockedBucket: 2, remaining: 0, retryAfterSeconds: secondCheck.retryAfterSeconds };
  }
  const firstCheck = checkRateLimit(first.key, first.limit, first.windowMs, { consume: false });
  if (!firstCheck.allowed) {
    return { allowed: false, blockedBucket: 1, remaining: 0, retryAfterSeconds: firstCheck.retryAfterSeconds };
  }
  const needed = (state.buckets.has(first.key) ? 0 : 1) + (state.buckets.has(second.key) ? 0 : 1);
  if (state.buckets.size + needed > maxBuckets) {
    return { allowed: false, blockedBucket: 1, remaining: 0, retryAfterSeconds: 30 };
  }
  const firstDone = checkRateLimit(first.key, first.limit, first.windowMs, { consume: true });
  const secondDone = checkRateLimit(second.key, second.limit, second.windowMs, { consume: true });
  return {
    allowed: true,
    blockedBucket: 0,
    remaining: Math.min(firstDone.remaining, secondDone.remaining),
    retryAfterSeconds: 0,
  };
}

export function getTrustedClientIp(headers: Headers): string | null {
  // Vercel owns this header. Next.js alone lets incoming clients supply forwarding headers.
  const forwarded = process.env.VERCEL === '1'
    ? headers.get('x-vercel-forwarded-for')?.trim()
    : undefined;
  return forwarded && isIP(forwarded) ? forwarded : null;
}

export function getClientIp(headers: Headers): string {
  return getTrustedClientIp(headers) ?? '127.0.0.1';
}

export function tooManyRequests(message: string, retryAfterSeconds: number): Response {
  return Response.json({ error: message }, {
    status: 429,
    headers: { 'Retry-After': String(retryAfterSeconds) },
  });
}

export class RequestError extends Error {
  constructor(message: string, readonly status: 400 | 413 | 422) {
    super(message);
  }
}

export function requestErrorResponse(error: unknown, fallback: string): Response {
  return error instanceof RequestError
    ? Response.json({ error: error.message }, { status: error.status })
    : Response.json({ error: fallback }, { status: 500 });
}

export async function readJsonObject(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  if (Number(request.headers.get('content-length')) > maxBytes) {
    throw new RequestError('Request body is too large.', 413);
  }
  if (!request.body) throw new RequestError('Invalid JSON body.', 400);

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let length = 0;
  let text = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        void reader.cancel().catch(() => undefined);
        throw new RequestError('Request body is too large.', 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    const parsed: unknown = JSON.parse(text + decoder.decode());
    if (!isRecord(parsed)) throw new RequestError('Expected a JSON object.', 400);
    return parsed;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError('Invalid JSON body.', 400);
  } finally {
    reader.releaseLock();
  }
}
