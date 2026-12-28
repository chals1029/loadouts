export type WeaponClass =
  | 'AR'
  | 'SMG'
  | 'Sniper'
  | 'LMG'
  | 'Shotgun'
  | 'Marksman'
  | 'Pistol';

export type GameMode = 'MP' | 'BR';

export type MpSubMode = 'hp-dom-ctrl' | 'snd' | 'fl-tdm';

export const MP_SUB_MODES: Array<{
  value: MpSubMode;
  label: string;
  shortLabel: string;
  icon: string;
}> = [
  {
    value: 'hp-dom-ctrl',
    label: 'Hardpoint, Domination & Control',
    shortLabel: 'HP / DOM / CTRL',
    icon: '/icons/mp-hp-dom-ctrl.png',
  },
  {
    value: 'snd',
    label: 'Search & Destroy',
    shortLabel: 'S&D',
    icon: '/icons/mp-snd.png',
  },
  {
    value: 'fl-tdm',
    label: 'Frontline & Team Deathmatch',
    shortLabel: 'FL / TDM',
    icon: '/icons/mp-fl-tdm.png',
  },
];

export const GAME_MODE_META: Record<GameMode, { label: string; shortLabel: string; icon: string }> = {
  MP: { label: 'Multiplayer', shortLabel: 'MP', icon: '/icons/mode-mp.png' },
  BR: { label: 'Battle Royale', shortLabel: 'BR', icon: '/icons/mode-br.png' },
};

export function isMpSubMode(value: unknown): value is MpSubMode {
  return value === 'hp-dom-ctrl' || value === 'snd' || value === 'fl-tdm';
}

export type Playstyle =
  | 'Aggressive'
  | 'Balanced'
  | 'Long Range'
  | 'Sniper Support'
  | 'Hipfire';

export type MetaTier = 'S';
export type MetaTierSetting = MetaTier | 'OFF';

export const META_TIER_SETTINGS: MetaTierSetting[] = ['S', 'OFF'];

export type AttachmentSlot =
  | 'Muzzle'
  | 'Barrel'
  | 'Optic'
  | 'Stock'
  | 'Perk'
  | 'Laser'
  | 'Underbarrel'
  | 'Ammunition'
  | 'Rear Grip';

export interface AttachmentItem {
  slot: AttachmentSlot;
  name: string;
}

export type StatKey =
  | 'damage'
  | 'fireRate'
  | 'accuracy'
  | 'mobility'
  | 'range'
  | 'control';

export const MAX_STAT_VALUE = 130;

export interface StatEntry {
  value: number; // 0 - 130
  delta: number; // e.g., +8, -5, 0
}

export type WeaponStats = Record<StatKey, StatEntry>;

export interface WeaponCatalogItem {
  slug: string;
  name: string;
  weaponClass: WeaponClass;
  mpTier: MetaTierSetting;
  mpScrimTier?: MetaTierSetting;
  brTier: MetaTierSetting;
  metaNote: string;
  baseStats: Record<StatKey, number>;
}

export interface EffectiveWeaponItem extends Omit<WeaponCatalogItem, 'mpTier' | 'brTier'> {
  mpTier: MetaTierSetting;
  brTier: MetaTierSetting;
  isOverridden?: boolean;
}

export interface MetaOverrideEntry {
  mpTier: MetaTierSetting;
  brTier: MetaTierSetting;
  metaNote?: string;
  updatedAt: string;
}

export interface DeviceBanRecord {
  id: string;
  deviceIdHash: string | null;
  ipHash: string | null;
  reason: string;
  bannedAt: string;
  expiresAt: string;
}

export interface LoadoutRecord {
  id: string;
  weaponSlug: string;
  weaponName: string;
  weaponClass: WeaponClass;
  title: string;
  mode: GameMode;
  mpSubMode?: MpSubMode | null;
  playstyle: Playstyle;
  attachments: AttachmentItem[];
  stats: WeaponStats;
  gunsmithCode: string;
  creatorName: string;
  creatorUid?: string | null;
  tiktokHandle?: string | null;
  instagramHandle?: string | null;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  upvotes: number;
  reports: number;
  isFeaturedMeta: boolean;
  createdAt: string;
}

export interface VisionScanResult {
  title?: string;
  weaponName: string;
  weaponSlug: string | null;
  weaponClass: WeaponClass | null;
  mode: GameMode;
  mpSubMode?: MpSubMode | null;
  playstyle: Playstyle;
  gunsmithCode: string;
  attachments: AttachmentItem[];
  stats: WeaponStats;
  confidence: 'high' | 'medium' | 'low';
  source: 'gemini-vision' | 'demo-fallback';
  warning?: string;
  moderationToken?: string;
}

export const ATTACHMENT_SLOTS: AttachmentSlot[] = [
  'Muzzle',
  'Barrel',
  'Optic',
  'Stock',
  'Perk',
  'Laser',
  'Underbarrel',
  'Ammunition',
  'Rear Grip',
];

export const WEAPON_CLASSES: WeaponClass[] = [
  'AR',
  'SMG',
  'Sniper',
  'LMG',
  'Shotgun',
  'Marksman',
  'Pistol',
];

export const PLAYSTYLES: Playstyle[] = [
  'Aggressive',
  'Balanced',
  'Long Range',
  'Sniper Support',
  'Hipfire',
];

export const STAT_META: Array<{ key: StatKey; label: string; short: string }> = [
  { key: 'damage', label: 'Damage', short: 'DMG' },
  { key: 'fireRate', label: 'Fire Rate', short: 'ROF' },
  { key: 'accuracy', label: 'Accuracy', short: 'ACC' },
  { key: 'mobility', label: 'Mobility', short: 'MOB' },
  { key: 'range', label: 'Range', short: 'RNG' },
  { key: 'control', label: 'Control', short: 'CTL' },
];

export const IMAGE_EXTENSIONS = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
} as const;

export type ScreenshotMimeType = keyof typeof IMAGE_EXTENSIONS;

export const MAX_SAVED_IMAGE_BYTES = 600 * 1024;
export const MAX_SCAN_IMAGE_BYTES = 3 * 1024 * 1024;

export function isScreenshotMimeType(value: unknown): value is ScreenshotMimeType {
  return typeof value === 'string' && Object.hasOwn(IMAGE_EXTENSIONS, value);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function sanitizeText(value: string): string {
  return value.replace(/[\p{Cc}\p{Cs}<>]/gu, '').replace(/\p{Bidi_Control}/gu, '').trim();
}

export function isLoadoutId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 64 &&
    /^(?:seed-[a-z0-9]+(?:-[a-z0-9]+)*|bld-[a-z0-9]+-[a-f0-9]{8})$/.test(value);
}

export function formatLoadoutSubtitle(weaponName: string, title: string): string {
  const cleanTitle = title.trim();
  const cleanWeapon = weaponName.trim();
  if (!cleanTitle) return '';
  if (!cleanWeapon) return cleanTitle;
  const escaped = cleanWeapon.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stripped = cleanTitle.replace(new RegExp(`^${escaped}\\s*[-—–:|]\\s*`, 'i'), '').trim();
  if (stripped.toLowerCase() === cleanWeapon.toLowerCase()) return '';
  return stripped || cleanTitle;
}

export function formatLoadoutHeading(weaponName: string, title: string): string {
  const cleanWeapon = weaponName.trim();
  const subtitle = formatLoadoutSubtitle(cleanWeapon, title);
  return subtitle ? `${cleanWeapon} — ${subtitle}` : cleanWeapon;
}
