import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CODM_WEAPONS, STARTER_LOADOUTS } from './codm-catalog';
import { checkRateLimit, checkRateLimitPair, RequestError } from './rate-limit';
import {
  IMAGE_EXTENSIONS,
  MAX_SAVED_IMAGE_BYTES,
  isRecord,
  isScreenshotMimeType,
  type DeviceBanRecord,
  type EffectiveWeaponItem,
  type LoadoutRecord,
  type MetaOverrideEntry,
  type MpSubMode,
  type ScreenshotMimeType,
} from './types';

const VERCEL_STORE_DIR = process.env.VERCEL === '1' ? path.join(tmpdir(), 'codm-loadouts') : null;
const DATA_DIR = path.join(VERCEL_STORE_DIR ?? process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'loadouts.json');
const META_FILE = path.join(DATA_DIR, 'meta-overrides.json');
const BANS_FILE = path.join(DATA_DIR, 'device-bans.json');
const UPLOAD_DIR = VERCEL_STORE_DIR ? path.join(VERCEL_STORE_DIR, 'uploads') : path.resolve('public', 'uploads');
const LOCAL_PREFIX = '/uploads/';
const SUPABASE_BUCKET = 'loadout-images';
const STORAGE_PATH = `/storage/v1/object/public/${SUPABASE_BUCKET}/`;
const SEED_IMAGE_URL = /^\/seeds\/[a-z0-9-]+\.webp$/;
const UPLOAD_NAME = /^(?:\d{13}-[a-f0-9]{12}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})-(?:full|thumb)\.(?:webp|jpg|png)$/;

const shared = globalThis as typeof globalThis & { codmLocalWriteQueue?: Promise<void> };
let supabase: { client: SupabaseClient; origin: string } | undefined;

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url && !serviceKey) return null;
  if (!url || !serviceKey) throw new Error('Incomplete Supabase configuration.');
  if (supabase) return supabase;

  const origin = new URL(url).origin;
  if (!origin.startsWith('https://') || (url !== origin && url !== `${origin}/`)) {
    throw new Error('Supabase requires an HTTPS project URL.');
  }
  supabase = {
    client: createClient(origin, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
    origin,
  };
  return supabase;
}

export function isSupabaseConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

interface SupabaseRow {
  id: string;
  weapon_slug: string;
  weapon_name: string;
  weapon_class: LoadoutRecord['weaponClass'];
  title: string;
  mode: LoadoutRecord['mode'];
  mp_sub_mode: MpSubMode | null;
  playstyle: LoadoutRecord['playstyle'];
  attachments: LoadoutRecord['attachments'];
  stats: LoadoutRecord['stats'];
  gunsmith_code: string;
  creator_name: string;
  creator_uid: string | null;
  tiktok_handle: string | null;
  instagram_handle: string | null;
  image_url: string | null;
  thumbnail_url: string | null;
  upvotes: number;
  reports: number;
  is_featured_meta: boolean;
  created_at: string;
}

function filenameFromUrl(url: unknown, prefix: string): string | null {
  if (typeof url !== 'string' || !url.startsWith(prefix)) return null;
  const filename = url.slice(prefix.length);
  return UPLOAD_NAME.test(filename) ? filename : null;
}

function publicImageUrl(url: unknown, prefix: string): string | null {
  if (typeof url === 'string' && SEED_IMAGE_URL.test(url)) return url;
  const filename = filenameFromUrl(url, prefix);
  return filename ? prefix + filename : null;
}

function withSafeImageUrls(record: LoadoutRecord, prefix: string): LoadoutRecord {
  const imageUrl = publicImageUrl(record.imageUrl, prefix);
  return {
    ...record,
    imageUrl,
    thumbnailUrl: publicImageUrl(record.thumbnailUrl, prefix) ?? imageUrl,
  };
}

function fromRow(row: SupabaseRow, prefix: string): LoadoutRecord {
  return withSafeImageUrls({
    id: row.id,
    weaponSlug: row.weapon_slug,
    weaponName: row.weapon_name,
    weaponClass: row.weapon_class,
    title: row.title,
    mode: row.mode,
    mpSubMode: row.mode === 'MP' ? row.mp_sub_mode ?? null : null,
    playstyle: row.playstyle,
    attachments: row.attachments,
    stats: row.stats,
    gunsmithCode: row.gunsmith_code,
    creatorName: row.creator_name,
    creatorUid: row.creator_uid ?? null,
    tiktokHandle: row.tiktok_handle ?? null,
    instagramHandle: row.instagram_handle ?? null,
    imageUrl: row.image_url,
    thumbnailUrl: row.thumbnail_url,
    upvotes: row.upvotes,
    reports: row.reports,
    isFeaturedMeta: row.is_featured_meta,
    createdAt: row.created_at,
  }, prefix);
}

function toRow(rec: LoadoutRecord): SupabaseRow {
  return {
    id: rec.id,
    weapon_slug: rec.weaponSlug,
    weapon_name: rec.weaponName,
    weapon_class: rec.weaponClass,
    title: rec.title,
    mode: rec.mode,
    mp_sub_mode: rec.mode === 'MP' ? rec.mpSubMode ?? null : null,
    playstyle: rec.playstyle,
    attachments: rec.attachments,
    stats: rec.stats,
    gunsmith_code: rec.gunsmithCode,
    creator_name: rec.creatorName,
    creator_uid: rec.creatorUid ?? null,
    tiktok_handle: rec.tiktokHandle ?? null,
    instagram_handle: rec.instagramHandle ?? null,
    image_url: rec.imageUrl,
    thumbnail_url: rec.thumbnailUrl,
    upvotes: rec.upvotes,
    reports: rec.reports,
    is_featured_meta: rec.isFeaturedMeta,
    created_at: rec.createdAt,
  };
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

async function readLocalJson(file: string): Promise<unknown> {
  let raw: string;
  try {
    raw = await fs.readFile(/* turbopackIgnore: true */ file, 'utf8');
  } catch (error) {
    if (isMissingFile(error)) return undefined;
    throw error;
  }
  return raw.trim() ? JSON.parse(raw) : undefined;
}

async function readLocalLoadouts(): Promise<LoadoutRecord[]> {
  const parsed = await readLocalJson(DATA_FILE);
  if (parsed === undefined) return structuredClone(STARTER_LOADOUTS);
  if (!Array.isArray(parsed)) throw new Error('Invalid local loadout store.');
  return parsed as LoadoutRecord[];
}

async function writeLocalJson(file: string, data: unknown): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const temp = path.join(DATA_DIR, `.codm-${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temp, JSON.stringify(data, null, 2), { encoding: 'utf8', flag: 'wx' });
    await fs.rename(temp, file);
  } catch (error) {
    await fs.unlink(temp).catch(() => undefined);
    throw error;
  }
}

function writeLocalLoadouts(items: LoadoutRecord[]): Promise<void> {
  return writeLocalJson(DATA_FILE, items);
}

function queueLocalWrite<T>(operation: () => Promise<T>): Promise<T> {
  const result = (shared.codmLocalWriteQueue ?? Promise.resolve()).then(operation);
  shared.codmLocalWriteQueue = result.then(() => undefined, () => undefined);
  return result;
}

interface MetaOverrideRow {
  weapon_slug: string;
  mp_tier: string;
  br_tier: string;
  meta_note: string;
  updated_at: string;
}

function normalizeMetaTier(value: unknown): MetaOverrideEntry['mpTier'] {
  return value === 'S' ? 'S' : 'OFF';
}

async function readLocalMetaOverrides(): Promise<Record<string, MetaOverrideEntry>> {
  const data = await readLocalJson(META_FILE);
  if (data === undefined) return {};
  if (!isRecord(data)) throw new Error('Invalid local meta overrides.');
  return data as Record<string, MetaOverrideEntry>;
}

export async function getEffectiveWeapons(): Promise<EffectiveWeaponItem[]> {
  const sb = getSupabaseAdmin();
  let overrides: Record<string, MetaOverrideEntry>;
  if (sb) {
    const { data, error } = await sb.client.from('meta_overrides').select('*');
    if (error) throw new Error('Failed to read meta overrides.');
    overrides = Object.fromEntries((data as MetaOverrideRow[]).map((row) => [row.weapon_slug, {
      mpTier: normalizeMetaTier(row.mp_tier),
      brTier: normalizeMetaTier(row.br_tier),
      metaNote: row.meta_note,
      updatedAt: row.updated_at,
    }]));
  } else {
    overrides = await readLocalMetaOverrides();
  }

  return CODM_WEAPONS.map((weapon) => {
    const override = overrides[weapon.slug];
    return override ? {
      ...weapon,
      mpTier: normalizeMetaTier(override.mpTier),
      brTier: normalizeMetaTier(override.brTier),
      metaNote: override.metaNote || weapon.metaNote,
      isOverridden: true,
    } : weapon;
  });
}

export async function setWeaponMetaOverride(slug: string, input: Omit<MetaOverrideEntry, 'updatedAt'>): Promise<void> {
  const updatedAt = new Date().toISOString();
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb.client.from('meta_overrides').upsert({
      weapon_slug: slug,
      mp_tier: input.mpTier,
      br_tier: input.brTier,
      ...(input.metaNote === undefined ? {} : { meta_note: input.metaNote }),
      updated_at: updatedAt,
    });
    if (error) throw new Error('Failed to save meta override.');
    return;
  }

  await queueLocalWrite(async () => {
    const overrides = await readLocalMetaOverrides();
    overrides[slug] = { ...overrides[slug], ...input, updatedAt };
    await writeLocalJson(META_FILE, overrides);
  });
}

export async function resetWeaponMetaOverride(slug?: string): Promise<void> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const removal = sb.client.from('meta_overrides').delete();
    const { error } = await (slug === undefined
      ? removal.not('weapon_slug', 'is', null)
      : removal.eq('weapon_slug', slug));
    if (error) throw new Error('Failed to reset meta overrides.');
    return;
  }

  await queueLocalWrite(async () => {
    const overrides = slug === undefined ? {} : await readLocalMetaOverrides();
    if (slug !== undefined) delete overrides[slug];
    await writeLocalJson(META_FILE, overrides);
  });
}

interface DeviceBanRow {
  id: string;
  device_id_hash: string | null;
  ip_hash: string | null;
  reason: string;
  banned_at: string;
  expires_at: string;
}

function fromBanRow(row: DeviceBanRow): DeviceBanRecord {
  return {
    id: row.id,
    deviceIdHash: row.device_id_hash,
    ipHash: row.ip_hash,
    reason: row.reason,
    bannedAt: row.banned_at,
    expiresAt: row.expires_at,
  };
}

async function readLocalBans(): Promise<DeviceBanRecord[]> {
  const data = await readLocalJson(BANS_FILE);
  if (data === undefined) return [];
  if (!Array.isArray(data)) throw new Error('Invalid local device bans.');
  const now = Date.now();
  return (data as DeviceBanRecord[]).filter((ban) => Date.parse(ban.expiresAt) > now);
}

export async function findActiveBan(deviceIdHash: string | null, ipHash: string | null): Promise<DeviceBanRecord | null> {
  const filters = [
    deviceIdHash && `device_id_hash.eq.${deviceIdHash}`,
    ipHash && `ip_hash.eq.${ipHash}`,
  ].filter(Boolean);
  if (!filters.length) return null;

  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.client.from('device_bans').select('*')
      .gt('expires_at', new Date().toISOString()).or(filters.join(','))
      .order('expires_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw new Error('Failed to check device bans.');
    return data ? fromBanRow(data as DeviceBanRow) : null;
  }

  return (await readLocalBans()).find((ban) =>
    (deviceIdHash !== null && ban.deviceIdHash === deviceIdHash) || (ipHash !== null && ban.ipHash === ipHash)
  ) ?? null;
}

export async function createDeviceBan(
  { deviceIdHash, ipHash, reason, durationMs }:
  Pick<DeviceBanRecord, 'deviceIdHash' | 'ipHash' | 'reason'> & { durationMs: number }
): Promise<DeviceBanRecord> {
  const id = deviceIdHash ?? ipHash;
  if (!id) throw new Error('Missing ban identity.');
  const now = Date.now();
  const ban = {
    id, deviceIdHash, ipHash, reason,
    bannedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + durationMs).toISOString(),
  };
  const sb = getSupabaseAdmin();
  if (sb) {
    const { error } = await sb.client.from('device_bans').upsert({
      id, device_id_hash: deviceIdHash, ip_hash: ipHash, reason,
      banned_at: ban.bannedAt, expires_at: ban.expiresAt,
    });
    if (error) throw new Error('Failed to save device ban.');
    return ban;
  }

  await queueLocalWrite(async () => {
    const bans = (await readLocalBans()).filter((existing) => existing.id !== id);
    await writeLocalJson(BANS_FILE, [ban, ...bans]);
  });
  return ban;
}

export async function listActiveBans(): Promise<DeviceBanRecord[]> {
  const sb = getSupabaseAdmin();
  let bans: DeviceBanRecord[];
  if (sb) {
    bans = [];
    const now = new Date().toISOString();
    let afterId: string | undefined;
    while (true) {
      let query = sb.client.from('device_bans').select('*').gt('expires_at', now).order('id').limit(500);
      if (afterId !== undefined) query = query.gt('id', afterId);
      const { data, error } = await query;
      if (error) throw new Error('Failed to list device bans.');
      const rows = data as DeviceBanRow[];
      const last = rows.at(-1);
      if (!last) break;
      bans.push(...rows.map(fromBanRow));
      afterId = last.id;
    }
  } else {
    bans = await readLocalBans();
  }
  return bans.sort((a, b) => Date.parse(b.bannedAt) - Date.parse(a.bannedAt));
}

export async function removeDeviceBan(id: string): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.client.from('device_bans').delete().eq('id', id).select('id').maybeSingle();
    if (error) throw new Error('Failed to remove device ban.');
    return Boolean(data);
  }

  return queueLocalWrite(async () => {
    const bans = await readLocalBans();
    const remaining = bans.filter((ban) => ban.id !== id);
    await writeLocalJson(BANS_FILE, remaining);
    return remaining.length !== bans.length;
  });
}

function imageMimeType(bytes: Buffer): ScreenshotMimeType | null {
  if (bytes.length >= 12 && bytes.subarray(0, 4).equals(Buffer.from('RIFF')) &&
      bytes.subarray(8, 12).equals(Buffer.from('WEBP'))) {
    return 'image/webp';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  return null;
}

export function maxBase64Length(maxBytes: number): number {
  return Math.ceil(maxBytes / 3) * 4;
}

export function decodeScreenshot(data: unknown, mimeType: unknown, maxBytes: number) {
  if (!isScreenshotMimeType(mimeType) || typeof data !== 'string' || !data) {
    throw new RequestError('Choose a WebP, JPEG, or PNG screenshot.', 422);
  }
  if (data.length > maxBase64Length(maxBytes)) {
    throw new RequestError('Screenshot is too large.', 413);
  }
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > maxBytes) throw new RequestError('Screenshot is too large.', 413);
  if (bytes.toString('base64') !== data || imageMimeType(bytes) !== mimeType) {
    throw new RequestError('Screenshot data does not match its image format.', 422);
  }
  return { mimeType, bytes };
}

function localUploadPath(filename: string): string | null {
  if (!UPLOAD_NAME.test(filename) || path.basename(filename) !== filename) return null;
  const target = path.resolve(UPLOAD_DIR, filename);
  return path.dirname(target) === UPLOAD_DIR ? target : null;
}

export async function readLocalImage(filename: string) {
  const target = localUploadPath(filename);
  if (!target) return null;

  try {
    const file = await fs.lstat(target);
    if (!file.isFile() || file.size > MAX_SAVED_IMAGE_BYTES) return null;
    const bytes = await fs.readFile(/* turbopackIgnore: true */ target);
    const mimeType = imageMimeType(bytes);
    return mimeType ? { mimeType, bytes } : null;
  } catch (error) {
    if (isMissingFile(error)) return null;
    throw error;
  }
}

export function decodeScreenshotDataUrl(dataUrl: string) {
  const separator = dataUrl.indexOf(',');
  const header = separator === -1 ? null : /^data:(image\/(?:webp|jpeg|png));base64$/.exec(dataUrl.slice(0, separator));
  if (!header) throw new RequestError('Expected a WebP, JPEG, or PNG data URL.', 422);

  const base64 = dataUrl.slice(separator + 1);
  return { base64, ...decodeScreenshot(base64, header[1], MAX_SAVED_IMAGE_BYTES) };
}

export async function saveCompressedImage(dataUrl: string, suffix: 'full' | 'thumb'): Promise<string> {
  const { bytes, mimeType } = decodeScreenshotDataUrl(dataUrl);
  const filename = `${randomUUID()}-${suffix}.${IMAGE_EXTENSIONS[mimeType]}`;
  const target = localUploadPath(filename);
  if (!target) throw new Error('Invalid upload filename.');
  const sb = getSupabaseAdmin();
  if (sb) {
    const bucket = sb.client.storage.from(SUPABASE_BUCKET);
    const { error } = await bucket.upload(filename, bytes, {
      contentType: mimeType,
      cacheControl: '3600',
      upsert: false,
    });
    if (error) throw new Error('Image upload failed.');
    return sb.origin + STORAGE_PATH + filename;
  }

  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  await fs.writeFile(target, bytes, { flag: 'wx' });
  return LOCAL_PREFIX + filename;
}

export async function removeLoadoutImages(urls: (string | null)[]): Promise<void> {
  try {
    const sb = getSupabaseAdmin();
    const prefix = sb ? sb.origin + STORAGE_PATH : LOCAL_PREFIX;
    const filenames = [...new Set(urls.map((url) => filenameFromUrl(url, prefix)))].filter(
      (name): name is string => name !== null
    );
    if (filenames.length === 0) return;
    if (sb) {
      const { error } = await sb.client.storage.from(SUPABASE_BUCKET).remove(filenames);
      if (error) throw error;
    } else {
      await Promise.all(filenames.map(async (filename) => {
        const target = localUploadPath(filename);
        if (!target) return;
        await fs.unlink(target).catch((error: unknown) => {
          if (!isMissingFile(error)) throw error;
        });
      }));
    }
  } catch {
    console.error('Could not remove a loadout image from storage.');
  }
}

async function listReportedLoadouts(client: SupabaseClient): Promise<SupabaseRow[]> {
  const reported: SupabaseRow[] = [];
  let afterId: string | undefined;
  // A stable cursor keeps clearing a report from shifting subsequent pages.
  while (true) {
    let query = client.from('loadouts').select('*').gt('reports', 0).order('id').limit(500);
    if (afterId !== undefined) query = query.gt('id', afterId);
    const { data, error } = await query;
    if (error) throw new Error('Failed to read reported loadouts.');

    const rows = data as SupabaseRow[];
    const last = rows.at(-1);
    if (!last) return reported;
    reported.push(...rows);
    afterId = last.id;
  }
}

export async function listLoadouts({ forModeration = false } = {}): Promise<LoadoutRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const newest = sb.client
      .from('loadouts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(forModeration ? 500 : 300);
    const [{ data, error }, reported] = await Promise.all([
      newest,
      forModeration ? listReportedLoadouts(sb.client) : [],
    ]);
    if (error) throw new Error('Failed to read loadouts.');

    let rows = data as SupabaseRow[];
    if (reported.length > 0) {
      const byId = new Map(rows.map((row) => [row.id, row]));
      for (const row of reported) byId.set(row.id, row);
      rows = [...byId.values()].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    }
    return rows.map((row) => fromRow(row, sb.origin + STORAGE_PATH));
  }

  return (await readLocalLoadouts()).map((record) => withSafeImageUrls(record, LOCAL_PREFIX));
}

export async function createLoadout(record: LoadoutRecord): Promise<LoadoutRecord> {
  const sb = getSupabaseAdmin();
  const prefix = sb ? sb.origin + STORAGE_PATH : LOCAL_PREFIX;
  const safeRecord = withSafeImageUrls(record, prefix);
  if (sb) {
    const { data, error, status } = await sb.client
      .from('loadouts')
      .insert(toRow(safeRecord))
      .select('*')
      .single();
    if (error) {
      // A definitive rejection permits cleanup. A transport failure can hide a committed insert.
      if (status >= 400 && status < 500 && status !== 408) {
        await removeLoadoutImages([record.imageUrl, record.thumbnailUrl]);
      }
      throw new Error('Failed to insert loadout.');
    }
    return fromRow(data as SupabaseRow, prefix);
  }

  return queueLocalWrite(async () => {
    const items = await readLocalLoadouts();
    items.unshift(safeRecord);
    await writeLocalLoadouts(items);
    return safeRecord;
  });
}

async function updateLocalLoadout(
  id: string,
  update: (target: LoadoutRecord) => void
): Promise<LoadoutRecord | null> {
  return queueLocalWrite(async () => {
    const items = await readLocalLoadouts();
    const target = items.find((item) => item.id === id);
    if (!target) return null;
    update(target);
    await writeLocalLoadouts(items);
    return withSafeImageUrls(target, LOCAL_PREFIX);
  });
}

async function readSupabaseLoadout(client: SupabaseClient, id: string): Promise<SupabaseRow | null> {
  const { data, error } = await client.from('loadouts').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error('Failed to read loadout.');
  return data as SupabaseRow | null;
}

export async function getLoadout(id: string): Promise<LoadoutRecord | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const row = await readSupabaseLoadout(sb.client, id);
    return row ? fromRow(row, sb.origin + STORAGE_PATH) : null;
  }

  const row = (await readLocalLoadouts()).find((item) => item.id === id);
  return row ? withSafeImageUrls(row, LOCAL_PREFIX) : null;
}

async function incrementLoadoutCounter(id: string, counter: 'upvotes' | 'reports') {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.client
      .rpc('increment_loadout_counter', { loadout_id: id, counter_name: counter })
      .maybeSingle();
    if (error) throw new Error('Failed to increment loadout counter.');
    return data ? fromRow(data as SupabaseRow, sb.origin + STORAGE_PATH) : null;
  }

  return updateLocalLoadout(id, (target) => { target[counter] += 1; });
}

export function incrementUpvote(id: string): Promise<LoadoutRecord | null> {
  return incrementLoadoutCounter(id, 'upvotes');
}

export async function decrementUpvote(id: string): Promise<LoadoutRecord | null> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return updateLocalLoadout(id, (target) => { target.upvotes = Math.max(0, target.upvotes - 1); });
  }

  const prefix = sb.origin + STORAGE_PATH;
  for (let retry = 0; retry <= 3; retry += 1) {
    const row = await readSupabaseLoadout(sb.client, id);
    if (!row) return null;
    if (row.upvotes <= 0) return fromRow(row, prefix);

    // The count condition keeps a concurrent vote from being overwritten.
    const { data, error } = await sb.client.from('loadouts').update({ upvotes: row.upvotes - 1 })
      .eq('id', id).eq('upvotes', row.upvotes).select('*').maybeSingle();
    if (error) throw new Error('Failed to decrement upvotes.');
    if (data) return fromRow(data as SupabaseRow, prefix);
  }
  throw new Error('Upvotes changed during the update.');
}

export function incrementReport(id: string): Promise<LoadoutRecord | null> {
  return incrementLoadoutCounter(id, 'reports');
}

export async function deleteLoadout(id: string): Promise<boolean> {
  const sb = getSupabaseAdmin();
  let urls: (string | null)[] | null;
  if (sb) {
    const { data, error } = await sb.client.from('loadouts')
      .delete().eq('id', id).select('image_url, thumbnail_url').maybeSingle();
    if (error) throw new Error('Failed to delete loadout.');
    urls = data ? [data.image_url, data.thumbnail_url] : null;
  } else {
    urls = await queueLocalWrite(async () => {
      const items = await readLocalLoadouts();
      const index = items.findIndex((item) => item.id === id);
      if (index === -1) return null;
      const [removed] = items.splice(index, 1);
      await writeLocalLoadouts(items);
      return [removed.imageUrl, removed.thumbnailUrl];
    });
  }
  if (!urls) return false;

  await removeLoadoutImages(urls);
  return true;
}

export async function updateLoadoutModeration(
  id: string,
  patch: { isFeaturedMeta?: boolean; clearReports?: boolean }
): Promise<LoadoutRecord | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const updates: Partial<SupabaseRow> = {};
    if (patch.isFeaturedMeta !== undefined) updates.is_featured_meta = patch.isFeaturedMeta;
    if (patch.clearReports) updates.reports = 0;
    const { data, error } = await sb.client
      .from('loadouts')
      .update(updates)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) throw new Error('Failed to update loadout moderation.');
    return data ? fromRow(data as SupabaseRow, sb.origin + STORAGE_PATH) : null;
  }

  return updateLocalLoadout(id, (target) => {
    if (patch.isFeaturedMeta !== undefined) target.isFeaturedMeta = patch.isFeaturedMeta;
    if (patch.clearReports) target.reports = 0;
  });
}

export async function consumeDurableRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  { consume = true }: { consume?: boolean } = {}
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return checkRateLimit(key, limit, windowMs, { consume });
  }
  try {
    const { data, error } = await sb.client.rpc('consume_rate_limit', {
      p_key: key,
      p_limit: limit,
      p_window_ms: windowMs,
      p_consume: consume,
    });
    const row = Array.isArray(data) ? data[0] : data;
    if (
      error ||
      !isRecord(row) ||
      typeof row.allowed !== 'boolean' ||
      typeof row.remaining !== 'number' ||
      typeof row.retry_after_seconds !== 'number'
    ) {
      throw error ?? new Error('Malformed consume_rate_limit response.');
    }
    return {
      allowed: row.allowed,
      remaining: Math.max(0, Math.floor(row.remaining)),
      retryAfterSeconds: Math.max(0, Math.ceil(row.retry_after_seconds)),
    };
  } catch {
    console.warn('[rate-limit] Durable rate-limit RPC failed; failing closed.');
    return { allowed: false, remaining: 0, retryAfterSeconds: 30 };
  }
}

export async function consumeDurableRateLimitPair(
  first: { key: string; limit: number; windowMs: number },
  second: { key: string; limit: number; windowMs: number }
): Promise<{ allowed: boolean; blockedBucket: 0 | 1 | 2; remaining: number; retryAfterSeconds: number }> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return checkRateLimitPair(first, second);
  }
  try {
    const { data, error } = await sb.client.rpc('consume_rate_limit_pair', {
      p_key1: first.key,
      p_limit1: first.limit,
      p_window_ms1: first.windowMs,
      p_key2: second.key,
      p_limit2: second.limit,
      p_window_ms2: second.windowMs,
    });
    const row = Array.isArray(data) ? data[0] : data;
    if (
      error ||
      !isRecord(row) ||
      typeof row.allowed !== 'boolean' ||
      typeof row.blocked_bucket !== 'number' ||
      typeof row.remaining !== 'number' ||
      typeof row.retry_after_seconds !== 'number'
    ) {
      throw error ?? new Error('Malformed consume_rate_limit_pair response.');
    }
    const blockedBucket = row.blocked_bucket === 1 ? 1 : row.blocked_bucket === 2 ? 2 : 0;
    return {
      allowed: row.allowed,
      blockedBucket,
      remaining: Math.max(0, Math.floor(row.remaining)),
      retryAfterSeconds: Math.max(0, Math.ceil(row.retry_after_seconds)),
    };
  } catch {
    console.warn('[rate-limit] Durable dual rate-limit RPC failed; failing closed.');
    return { allowed: false, blockedBucket: 1, remaining: 0, retryAfterSeconds: 30 };
  }
}
