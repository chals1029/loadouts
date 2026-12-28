import { authorizeAdmin } from '@/lib/admin-auth';
import { findWeaponBySlug } from '@/lib/codm-catalog';
import { readJsonObject, RequestError, requestErrorResponse } from '@/lib/rate-limit';
import { getEffectiveWeapons, resetWeaponMetaOverride, setWeaponMetaOverride } from '@/lib/store';
import { META_TIER_SETTINGS, sanitizeText, type MetaTierSetting } from '@/lib/types';

export const dynamic = 'force-dynamic';

function isMetaTierSetting(value: unknown): value is MetaTierSetting {
  return META_TIER_SETTINGS.some((setting) => setting === value);
}

export async function GET(request: Request) {
  const auth = await authorizeAdmin(request);
  if (auth instanceof Response) return auth;

  try {
    return Response.json({ weapons: await getEffectiveWeapons() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return requestErrorResponse(error, 'Failed to read weapon meta.');
  }
}

export async function PATCH(request: Request) {
  const auth = await authorizeAdmin(request);
  if (auth instanceof Response) return auth;

  try {
    const { slug, mpTier, brTier, metaNote: note } = await readJsonObject(request, 4096);
    if (typeof slug !== 'string' || !findWeaponBySlug(slug)) {
      throw new RequestError('Unknown weapon slug.', 422);
    }
    if (!isMetaTierSetting(mpTier) || !isMetaTierSetting(brTier)) {
      throw new RequestError('Meta tiers must be S or OFF.', 422);
    }
    if (note !== undefined && typeof note !== 'string') {
      throw new RequestError('Meta note must be text.', 422);
    }
    const metaNote = note === undefined ? undefined : sanitizeText(note);
    if (metaNote !== undefined && metaNote.length > 500) {
      throw new RequestError('Meta note must be 500 characters or fewer.', 422);
    }
    await setWeaponMetaOverride(slug, { mpTier, brTier, ...(metaNote === undefined ? {} : { metaNote }) });
    const weapons = await getEffectiveWeapons();
    return Response.json({ weapon: weapons.find((weapon) => weapon.slug === slug), weapons });
  } catch (error) {
    return requestErrorResponse(error, 'Failed to update weapon meta.');
  }
}

export async function DELETE(request: Request) {
  const auth = await authorizeAdmin(request);
  if (auth instanceof Response) return auth;

  try {
    const params = new URL(request.url).searchParams;
    const slugs = params.getAll('slug');
    const all = params.getAll('all');
    if (slugs.length === 1 && all.length === 0 && findWeaponBySlug(slugs[0])) {
      await resetWeaponMetaOverride(slugs[0]);
    } else if (slugs.length === 0 && all.length === 1 && all[0] === 'true') {
      await resetWeaponMetaOverride();
    } else {
      throw new RequestError('Provide one known weapon slug or all=true.', 400);
    }
    return Response.json({ weapons: await getEffectiveWeapons() });
  } catch (error) {
    return requestErrorResponse(error, 'Failed to reset weapon meta.');
  }
}
