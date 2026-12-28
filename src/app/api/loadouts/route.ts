import { createHash, randomBytes } from 'node:crypto';
import { buildDefaultStats, findWeaponByName, findWeaponBySlug } from '@/lib/codm-catalog';
import {
  banDevice,
  detectSexualImageWithGemini,
  detectSexualText,
  readLikedIds,
  reserveGeminiVisionRequest,
  verifyImageModerationToken,
  withModeratedWrite,
} from '@/lib/moderation';
import {
  RequestError,
  readJsonObject,
  requestErrorResponse,
  tooManyRequests,
} from '@/lib/rate-limit';
import {
  consumeDurableRateLimitPair,
  createLoadout,
  decodeScreenshotDataUrl,
  getEffectiveWeapons,
  isSupabaseConfigured,
  listLoadouts,
  maxBase64Length,
  readLocalImage,
  removeLoadoutImages,
  saveCompressedImage,
} from '@/lib/store';
import {
  ATTACHMENT_SLOTS,
  MAX_SAVED_IMAGE_BYTES,
  MAX_STAT_VALUE,
  MP_SUB_MODES,
  PLAYSTYLES,
  STAT_META,
  WEAPON_CLASSES,
  formatLoadoutSubtitle,
  isRecord,
  sanitizeText,
  type AttachmentItem,
  type LoadoutRecord,
  type WeaponCatalogItem,
} from '@/lib/types';

export const dynamic = 'force-dynamic';

const maxBodyBytes = 2 * maxBase64Length(MAX_SAVED_IMAGE_BYTES) + 32 * 1024;
const mpSubModes = MP_SUB_MODES.map(({ value }) => value);
const tiktokProfileUrl = /^(?:https?:\/\/)?(?:www\.)?tiktok\.com\/@([^/?#]+)\/?(?:[?#].*)?$/i;
const instagramProfileUrl = /^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([^/?#]+)\/?(?:[?#].*)?$/i;

function readText(value: unknown, field: string, maxLength: number): string {
  if (value === undefined) return '';
  if (typeof value !== 'string') throw new RequestError(`${field} must be text.`, 422);
  const text = sanitizeText(value);
  if (text.length > maxLength) {
    throw new RequestError(`${field} must be ${maxLength} characters or fewer.`, 422);
  }
  return text;
}

function readCreatorUid(value: unknown): string | null {
  if (value == null) return null;
  const message = 'CODM UID must be 6–24 digits.';
  if (typeof value !== 'string') throw new RequestError(message, 422);
  const uid = value.replace(/[\s\p{Dash_Punctuation}]/gu, '');
  if (!uid) return null;
  if (!/^[0-9]{6,24}$/.test(uid)) throw new RequestError(message, 422);
  return uid;
}

function readSocialHandle(value: unknown, platform: string, profileUrl: RegExp, maxLength: number): string | null {
  if (value == null) return null;
  if (typeof value !== 'string') throw new RequestError(`${platform} handle must be text.`, 422);
  const text = value.trim();
  const handle = (profileUrl.exec(text)?.[1] ?? text).replace(/^@\s*/, '');
  if (!handle) return null;
  if (handle.length > maxLength || !/^[a-zA-Z0-9._]+$/.test(handle)) {
    throw new RequestError(`${platform} handle must be 1–${maxLength} characters using letters, numbers, periods, or underscores.`, 422);
  }
  return handle;
}

function readOption<T extends string>(value: unknown, field: string, choices: readonly T[], fallback: T): T {
  if (value === undefined) return fallback;
  const match = choices.find((choice) => choice === value);
  if (match === undefined) throw new RequestError(`Invalid ${field}.`, 422);
  return match;
}

function readAttachments(value: unknown): AttachmentItem[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 5) {
    throw new RequestError('Provide up to 5 weapon attachments.', 422);
  }
  return value.map((item): AttachmentItem => {
    if (!isRecord(item)) throw new RequestError('Invalid attachment.', 422);
    const slot = ATTACHMENT_SLOTS.find((choice) => choice === item.slot);
    if (!slot) throw new RequestError('Invalid attachment slot.', 422);
    return { slot, name: readText(item.name, 'Attachment name', 80) };
  }).filter(({ name }) => name.length > 0);
}

function readStat(value: unknown, min: number, max: number, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RequestError('Stats must be finite numbers.', 422);
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

function readStats(value: unknown, catalogMatch?: WeaponCatalogItem) {
  const stats = buildDefaultStats(catalogMatch);
  if (value === undefined) return stats;
  if (!isRecord(value)) throw new RequestError('Invalid stats.', 422);

  for (const { key } of STAT_META) {
    const entry = value[key];
    if (entry === undefined) continue;
    if (!isRecord(entry)) throw new RequestError('Invalid stat entry.', 422);
    stats[key] = {
      value: readStat(entry.value, 0, MAX_STAT_VALUE, stats[key].value),
      delta: readStat(entry.delta, -50, 50, 0),
    };
  }
  return stats;
}

function readImageData(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new RequestError('Invalid screenshot data.', 422);
  return value;
}

function makeWeaponSlug(name: string): string {
  const slug = name.normalize('NFKD').toLowerCase().replace(/\p{Mark}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').slice(0, 48).replace(/^-|-$/g, '');
  return slug || `custom-${createHash('sha256').update(name.toLowerCase()).digest('hex').slice(0, 12)}`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const filename = url.pathname.startsWith('/uploads/')
    ? url.pathname.slice('/uploads/'.length)
    : url.searchParams.get('image');
  try {
    if (filename !== null) {
      const image = await readLocalImage(filename);
      if (!image) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(image.bytes), {
        headers: {
          'Content-Type': image.mimeType,
          'Cache-Control': 'public, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    const [loadouts, weapons] = await Promise.all([listLoadouts(), getEffectiveWeapons()]);
    return Response.json({
      loadouts,
      weapons,
      likedIds: readLikedIds(request.headers),
      storageMode: isSupabaseConfigured() ? 'supabase' : 'local',
      visionConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return requestErrorResponse(error, 'Failed to read loadouts.');
  }
}

export async function POST(request: Request) {
  return withModeratedWrite(request, 'Failed to save loadout.', async (identity) => {
    const actor = identity.ipHash ?? identity.deviceIdHash;
    const limit = await consumeDurableRateLimitPair(
      { key: `upload:burst:${actor}`, limit: 6, windowMs: 10 * 60 * 1000 },
      { key: `upload:day:${actor}`, limit: 20, windowMs: 24 * 60 * 60 * 1000 }
    );
    if (!limit.allowed) {
      return tooManyRequests(
        limit.blockedBucket === 2
          ? 'Daily upload limit reached. Please try again tomorrow.'
          : 'Upload limit reached. Please try again later.',
        limit.retryAfterSeconds
      );
    }

    let imageUrl: string | null = null;
    let thumbnailUrl: string | null = null;
    let persistingToSupabase = false;
    try {
      const body = await readJsonObject(request, maxBodyBytes);
      if (body.imageUrl != null || body.thumbnailUrl != null) {
        throw new RequestError('Upload screenshot data instead of an image URL.', 422);
      }
      const fullImageData = readImageData(body.fullImageDataUrl);
      const thumbImageData = readImageData(body.thumbImageDataUrl);
      const rawSlug = readText(body.weaponSlug, 'Weapon slug', 48);
      if (rawSlug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(rawSlug)) {
        throw new RequestError('Invalid weapon slug.', 422);
      }
      const rawName = readText(body.weaponName, 'Weapon name', 48);
      const catalogMatch = findWeaponBySlug(rawSlug) ?? findWeaponByName(rawName);
      const weaponName = catalogMatch?.name ?? (rawName || (fullImageData ? 'CODM Loadout' : ''));
      if (!weaponName) throw new RequestError('Weapon name is required.', 422);

      const weaponClass = readOption(body.weaponClass, 'weapon class', WEAPON_CLASSES, 'AR');
      const mode = readOption(body.mode, 'game mode', ['MP', 'BR'] as const, 'MP');
      const mpSubMode = mode === 'MP'
        ? readOption(body.mpSubMode, 'multiplayer sub-mode', mpSubModes, 'hp-dom-ctrl')
        : null;
      const playstyle = readOption(body.playstyle, 'playstyle', PLAYSTYLES, 'Balanced');
      const rawTitle = readText(body.title, 'Build title', 64);
      const title = formatLoadoutSubtitle(weaponName, formatLoadoutSubtitle(rawName, rawTitle)) ||
        `${mode} ${playstyle} Build`;
      const attachments = readAttachments(body.attachments);
      if (!fullImageData && attachments.length === 0) {
        throw new RequestError('Add at least 1 weapon attachment or upload a screenshot before publishing.', 422);
      }
      const stats = readStats(body.stats, catalogMatch);
      const gunsmithCode = readText(body.gunsmithCode, 'Gunsmith code', 48);
      const creatorName = readText(body.creatorName, 'Creator name', 32) || 'Anonymous';
      const creatorUid = readCreatorUid(body.creatorUid);
      const tiktokHandle = readSocialHandle(body.tiktokHandle, 'TikTok', tiktokProfileUrl, 32);
      const instagramHandle = readSocialHandle(body.instagramHandle, 'Instagram', instagramProfileUrl, 30);

      const blockedMessage = 'Upload blocked: sexual/NSFW content detected. This device has been banned for 3 days.';
      if (detectSexualText([
        title, creatorName, gunsmithCode, weaponName, tiktokHandle ?? '', instagramHandle ?? '',
        ...attachments.map(({ name }) => name),
      ])) {
        return banDevice(identity, 'Sexual/NSFW upload text', blockedMessage);
      }
      if (process.env.GEMINI_API_KEY?.trim()) {
        const moderationToken = typeof body.moderationToken === 'string' ? body.moderationToken : undefined;
        for (const dataUrl of new Set([fullImageData, thumbImageData])) {
          if (dataUrl === null) continue;
          if (request.signal.aborted) {
            return Response.json({ error: 'Upload canceled.' }, { status: 499 });
          }
          const image = decodeScreenshotDataUrl(dataUrl);
          if (verifyImageModerationToken(moderationToken, image.bytes)) continue;
          const budget = await reserveGeminiVisionRequest();
          if (!budget.allowed) {
            return tooManyRequests('Image moderation limit reached. Please try again later.', budget.retryAfterSeconds);
          }
          const moderation = await detectSexualImageWithGemini(
            image.base64,
            image.mimeType,
            request.signal
          );
          if (request.signal.aborted) {
            return Response.json({ error: 'Upload canceled.' }, { status: 499 });
          }
          if (moderation.flagged) return banDevice(identity, 'Sexual/NSFW upload image', blockedMessage);
          if (!moderation.checked) {
            return Response.json({ error: 'Screenshot moderation is unavailable. Please try again later.' }, { status: 503 });
          }
        }
      }

      if (request.signal.aborted) {
        return Response.json({ error: 'Upload canceled.' }, { status: 499 });
      }

      if (fullImageData !== null) imageUrl = await saveCompressedImage(fullImageData, 'full');
      if (request.signal.aborted) {
        if (imageUrl) await removeLoadoutImages([imageUrl]);
        return Response.json({ error: 'Upload canceled.' }, { status: 499 });
      }
      if (thumbImageData !== null) {
        thumbnailUrl =
          thumbImageData === fullImageData
            ? imageUrl
            : await saveCompressedImage(thumbImageData, 'thumb');
      }
      if (request.signal.aborted) {
        if (imageUrl || thumbnailUrl) await removeLoadoutImages([imageUrl, thumbnailUrl]);
        return Response.json({ error: 'Upload canceled.' }, { status: 499 });
      }
      const record: LoadoutRecord = {
        id: `bld-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
        weaponSlug: catalogMatch?.slug ?? makeWeaponSlug(weaponName),
        weaponName,
        weaponClass: catalogMatch?.weaponClass ?? weaponClass,
        title,
        mode,
        mpSubMode,
        playstyle,
        attachments,
        stats,
        gunsmithCode,
        creatorName,
        creatorUid,
        tiktokHandle,
        instagramHandle,
        imageUrl,
        thumbnailUrl: thumbnailUrl ?? imageUrl,
        upvotes: 1,
        reports: 0,
        isFeaturedMeta: false,
        createdAt: new Date().toISOString(),
      };

      persistingToSupabase = isSupabaseConfigured();
      return Response.json({ loadout: await createLoadout(record) }, { status: 201 });
    } catch (error) {
      if (!persistingToSupabase && (imageUrl || thumbnailUrl)) {
        await removeLoadoutImages([imageUrl, thumbnailUrl]);
      }
      throw error;
    }
  });
}
