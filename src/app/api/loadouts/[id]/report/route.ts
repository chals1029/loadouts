import { withModeratedWrite } from '@/lib/moderation';
import { checkRateLimit, tooManyRequests } from '@/lib/rate-limit';
import { incrementReport } from '@/lib/store';
import { isLoadoutId } from '@/lib/types';

const hour = 60 * 60 * 1000;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return withModeratedWrite(request, 'Report failed.', async (identity) => {
    const { id } = await context.params;
    if (!isLoadoutId(id)) return Response.json({ error: 'Invalid loadout id.' }, { status: 400 });

    const ip = identity.ipHash ?? 'local';
    const total = checkRateLimit(`report:${ip}`, 60, hour);
    if (!total.allowed) return tooManyRequests('Too many requests.', total.retryAfterSeconds);
    const target = checkRateLimit(`report:${ip}:${id}`, 2, hour);
    if (!target.allowed) return tooManyRequests('Already reported this loadout.', target.retryAfterSeconds);

    const loadout = await incrementReport(id);
    if (!loadout) return Response.json({ error: 'Loadout not found.' }, { status: 404 });
    return Response.json({ ok: true, reports: loadout.reports });
  });
}
