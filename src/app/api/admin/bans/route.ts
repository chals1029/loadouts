import { authorizeAdmin } from '@/lib/admin-auth';
import { requestErrorResponse } from '@/lib/rate-limit';
import { listActiveBans, removeDeviceBan } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authorizeAdmin(request);
  if (auth instanceof Response) return auth;

  try {
    return Response.json({ bans: await listActiveBans() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return requestErrorResponse(error, 'Failed to read device bans.');
  }
}

export async function DELETE(request: Request) {
  const auth = await authorizeAdmin(request);
  if (auth instanceof Response) return auth;

  try {
    const ids = new URL(request.url).searchParams.getAll('id');
    const [id] = ids;
    if (ids.length !== 1 || !/^[a-f0-9]{64}$/.test(id)) {
      return Response.json({ error: 'Invalid device ban id.' }, { status: 400 });
    }
    if (!(await removeDeviceBan(id))) {
      return Response.json({ error: 'Device ban not found.' }, { status: 404 });
    }
    return Response.json({ ok: true, id });
  } catch (error) {
    return requestErrorResponse(error, 'Failed to remove device ban.');
  }
}
