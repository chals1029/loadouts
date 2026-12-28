import { authorizeAdmin } from '@/lib/admin-auth';
import {
  RequestError,
  readJsonObject,
  requestErrorResponse,
} from '@/lib/rate-limit';
import { deleteLoadout, isSupabaseConfigured, listLoadouts, updateLoadoutModeration } from '@/lib/store';
import { isLoadoutId } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await authorizeAdmin(request);
  if (auth instanceof Response) return auth;

  try {
    return Response.json({
      loadouts: await listLoadouts({ forModeration: true }),
      usingDevFallbackKey: auth.usingDevFallbackKey,
      storageMode: isSupabaseConfigured() ? 'supabase' : 'local',
      visionConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return requestErrorResponse(error, 'Failed to load moderation data.');
  }
}

export async function PATCH(request: Request) {
  const auth = await authorizeAdmin(request);
  if (auth instanceof Response) return auth;

  try {
    const { id, isFeaturedMeta, clearReports } = await readJsonObject(request, 2048);
    if (!isLoadoutId(id)) throw new RequestError('Invalid loadout id.', 400);
    if ((isFeaturedMeta !== undefined && typeof isFeaturedMeta !== 'boolean') ||
        (clearReports !== undefined && typeof clearReports !== 'boolean')) {
      throw new RequestError('Moderation fields must be booleans.', 422);
    }
    if (isFeaturedMeta === undefined && clearReports !== true) {
      throw new RequestError('Choose a moderation action.', 422);
    }

    const loadout = await updateLoadoutModeration(id, { isFeaturedMeta, clearReports });
    if (!loadout) return Response.json({ error: 'Loadout not found.' }, { status: 404 });
    return Response.json({ loadout });
  } catch (error) {
    return requestErrorResponse(error, 'Failed to update loadout.');
  }
}

export async function DELETE(request: Request) {
  const auth = await authorizeAdmin(request);
  if (auth instanceof Response) return auth;

  try {
    const ids = new URL(request.url).searchParams.getAll('id');
    const [id] = ids;
    if (ids.length !== 1 || !isLoadoutId(id)) throw new RequestError('Invalid loadout id.', 400);
    if (!(await deleteLoadout(id))) {
      return Response.json({ error: 'Loadout not found.' }, { status: 404 });
    }
    return Response.json({ ok: true, id });
  } catch (error) {
    return requestErrorResponse(error, 'Failed to delete loadout.');
  }
}
