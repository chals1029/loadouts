'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  ChevronDown,
  Crosshair,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trophy,
  X,
} from 'lucide-react';
import { CODM_WEAPONS, findWeaponBySlug } from '@/lib/codm-catalog';
import {
  GAME_MODE_META,
  MP_SUB_MODES,
  WEAPON_CLASSES,
  type EffectiveWeaponItem,
  type GameMode,
  type LoadoutRecord,
  type MetaTier,
  type MpSubMode,
  type WeaponClass,
} from '@/lib/types';
import { ModeIcon } from './armory-ui';
import { trapTabKey } from './focusTrap';
import { LoadoutLightbox } from './LoadoutLightbox';
import { MetaTierView } from './MetaTierView';
import { lockBodyScroll } from './scrollLock';
import { ThemeToggle } from './ThemeToggle';
import { UploadLoadoutModal } from './UploadLoadoutModal';
import { WarzoneLoadoutCard } from './WarzoneLoadoutCard';

type PrimaryTab = 'loadouts' | 'meta';
type ModeFilter = 'ALL' | GameMode;
type MpSubModeFilter = 'ALL' | MpSubMode;
type CategoryFilter = 'ALL' | WeaponClass;
type SortOption = 'trending' | 'top' | 'newest';

interface ToastItem {
  id: string;
  tone: 'success' | 'info' | 'error';
  message: string;
}

interface LoadoutHubProps {
  initialLoadouts?: LoadoutRecord[];
  initialWeapons?: EffectiveWeaponItem[];
  initialVisionConfigured?: boolean;
}

const UPVOTED_STORAGE_KEY = 'codm_upvoted_loadouts_v1';
const REPORTED_STORAGE_KEY = 'codm_reported_loadouts_v1';

const PRIMARY_TABS: Array<{ id: PrimaryTab; label: string }> = [
  { id: 'loadouts', label: 'Armory' },
  { id: 'meta', label: 'Meta Tiers' },
];

const SORT_OPTIONS: Array<{ id: SortOption; label: string }> = [
  { id: 'trending', label: 'Trending' },
  { id: 'top', label: 'Top Rated' },
  { id: 'newest', label: 'Newest' },
];

const segBase =
  'btn-tactile inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-sm px-3 text-sm font-semibold whitespace-nowrap';
const segOn = 'bg-ink text-canvas';
const segOff = 'text-muted hover:bg-raised hover:text-ink';
const chipBase =
  'btn-tactile inline-flex min-h-11 min-w-11 shrink-0 items-center gap-2 rounded border px-3 text-sm font-semibold whitespace-nowrap';
const chipOn = 'border-ink bg-ink text-canvas';
const chipOff = 'border-line bg-surface text-ink hover:border-edge hover:bg-raised';
const solidBtn =
  'btn-tactile inline-flex min-h-11 items-center justify-center gap-2 rounded bg-ink px-4 text-sm font-semibold text-canvas hover:bg-ink/85';
const clearBtn =
  'btn-tactile inline-flex size-11 shrink-0 items-center justify-center rounded text-muted hover:bg-raised hover:text-ink';
const menuPanel =
  'absolute top-full left-0 z-40 mt-2 lg:right-0 lg:left-auto rounded-md border border-line bg-surface p-1.5 shadow-xl';
const optionBase =
  'btn-tactile flex min-h-11 w-full items-center justify-between gap-3 rounded-sm px-3 text-left text-sm focus-visible:-outline-offset-2!';
const optionOn = 'bg-ink text-canvas';
const optionOff = 'text-ink hover:bg-raised';
const inputBase =
  'armory-search min-h-11 w-full rounded border border-line bg-surface pr-11 pl-10 text-base text-ink placeholder:text-muted focus-visible:-outline-offset-1! md:text-sm';
const inputClear =
  'absolute top-1/2 right-0 grid size-11 -translate-y-1/2 place-items-center rounded text-muted hover:text-ink';
const dockTab =
  'btn-tactile flex flex-col items-center justify-center gap-1 border-t-2 text-xs font-semibold focus-visible:-outline-offset-4!';
const dockOn = 'border-gold text-ink';
const dockOff = 'border-transparent text-muted';
const sheetLabel = 'text-sm font-semibold text-ink';

function readIdSet(key: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v) => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function writeIdSet(key: string, ids: Set<string>) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore storage quota issues
  }
}

function updateIdMembership(ids: Set<string>, id: string, included: boolean) {
  const next = new Set(ids);
  if (included) next.add(id);
  else next.delete(id);
  return next;
}

function formatServerErrorMessage(
  res: Response,
  serverError: unknown,
  fallback: string
): string {
  const base =
    typeof serverError === 'string' && serverError.trim().length > 0
      ? serverError.trim()
      : fallback;
  const retryAfter = res.headers.get('Retry-After')?.trim();
  if (!retryAfter) return base;
  const secs = Number(retryAfter);
  if (Number.isFinite(secs) && secs > 0) {
    if (/\b\d+\s*(s|sec|second|min|minute)/i.test(base)) return base;
    const label = secs >= 60 ? `${Math.ceil(secs / 60)}m` : `${Math.ceil(secs)}s`;
    return `${base} Retry in ${label}.`;
  }
  return base;
}

function trendingScore(item: LoadoutRecord): number {
  const ageHours = Math.max(0, (Date.now() - new Date(item.createdAt).getTime()) / 3600000);
  const featuredBoost = item.isFeaturedMeta ? 35 : 0;
  return (item.upvotes + featuredBoost) / Math.pow(ageHours + 4, 0.35);
}

function normalizeSearch(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function LoadoutCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="min-w-0 overflow-hidden rounded-md border border-line bg-surface"
    >
      <div className="space-y-2.5 p-4">
        <div className="h-7 w-40 animate-pulse rounded-sm bg-raised" />
        <div className="h-4 w-56 animate-pulse rounded-sm bg-raised" />
      </div>
      <div className="aspect-[20/9] animate-pulse bg-raised" />
      <div className="space-y-4 p-4">
        <div className="h-14 animate-pulse rounded-sm bg-raised" />
        <div className="h-11 w-48 animate-pulse rounded bg-raised" />
      </div>
    </div>
  );
}

interface GunOptionsProps {
  options: EffectiveWeaponItem[];
  selectedSlug: string | null;
  modeFilter: ModeFilter;
  query: string;
  gunCount: number;
  buildCount: number;
  buildCountBySlug: Map<string, number>;
  onPick: (slug: string | null) => void;
}

/* Listbox options shared by the desktop combobox and the mobile sheet. */
function GunOptions({
  options,
  selectedSlug,
  modeFilter,
  query,
  gunCount,
  buildCount,
  buildCountBySlug,
  onPick,
}: GunOptionsProps) {
  return (
    <>
      <button
        type="button"
        role="option"
        aria-selected={selectedSlug === null}
        onClick={() => onPick(null)}
        className={`${optionBase} ${selectedSlug === null ? optionOn : optionOff}`}
      >
        <span className="font-semibold">All Guns ({gunCount})</span>
        <span className="flex shrink-0 items-center gap-1.5 text-[13px] tabular-nums">
          {buildCount} {buildCount === 1 ? 'build' : 'builds'}
          {selectedSlug === null && <Check className="size-4" aria-hidden="true" />}
        </span>
      </button>

      {options.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-pretty text-muted">
          {query.trim() ? (
            <>No guns match &ldquo;{query.trim()}&rdquo;.</>
          ) : (
            'No guns in this category.'
          )}
        </p>
      ) : (
        options.map((w) => {
          const isSelected = selectedSlug === w.slug;
          const count = buildCountBySlug.get(w.slug) ?? 0;
          const isMeta =
            (modeFilter !== 'BR' && (w.mpTier === 'S' || w.mpScrimTier === 'S')) ||
            (modeFilter !== 'MP' && w.brTier === 'S');

          return (
            <button
              key={w.slug}
              type="button"
              role="option"
              aria-selected={isSelected}
              onClick={() => onPick(w.slug)}
              className={`${optionBase} ${isSelected ? optionOn : optionOff}`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate font-semibold">{w.name}</span>
                {w.slug === 'signal-50' && (
                  <span
                    className={`shrink-0 rounded-sm px-1.5 text-xs font-bold ${
                      isSelected ? 'bg-canvas text-ink' : 'bg-ink text-canvas'
                    }`}
                  >
                    NEW
                  </span>
                )}
                {isMeta && (
                  <span className="font-display shrink-0 rounded-sm bg-gold px-1.5 text-xs font-bold text-[#09090B]">
                    S
                  </span>
                )}
                <span className={`shrink-0 text-[13px] ${isSelected ? '' : 'text-muted'}`}>
                  {w.weaponClass}
                </span>
              </span>
              <span
                className={`flex shrink-0 items-center gap-1.5 text-[13px] tabular-nums ${
                  isSelected || count > 0 ? '' : 'text-muted'
                }`}
              >
                {count > 0 ? `${count} ${count === 1 ? 'build' : 'builds'}` : '0'}
                {isSelected && <Check className="size-4" aria-hidden="true" />}
              </span>
            </button>
          );
        })
      )}
    </>
  );
}

export function LoadoutHub({
  initialLoadouts,
  initialWeapons,
  initialVisionConfigured = false,
}: LoadoutHubProps) {
  const [loadouts, setLoadouts] = useState<LoadoutRecord[]>(initialLoadouts ?? []);
  const [weapons, setWeapons] = useState<EffectiveWeaponItem[]>(
    () => initialWeapons ?? CODM_WEAPONS
  );
  const [visionConfigured, setVisionConfigured] = useState<boolean>(initialVisionConfigured);

  const [loading, setLoading] = useState<boolean>(initialLoadouts === undefined);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<PrimaryTab>('loadouts');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('ALL');
  const [mpSubModeFilter, setMpSubModeFilter] = useState<MpSubModeFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('trending');
  const [selectedWeaponSlug, setSelectedWeaponSlug] = useState<string | null>(null);
  const [openFilter, setOpenFilter] = useState<'guns' | 'categories' | null>(null);
  const [gunSearchQuery, setGunSearchQuery] = useState<string>('');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const [mobileFilterSection, setMobileFilterSection] = useState<'all' | 'guns' | 'categories'>('all');
  const gunsMenuOpen = openFilter === 'guns';
  const categoryMenuOpen = openFilter === 'categories';

  const [upvotedIds, setUpvotedIds] = useState<Set<string>>(() => new Set());
  const [likesReady, setLikesReady] = useState(false);
  const [optimisticLikes, setOptimisticLikes] = useState<Map<string, boolean>>(() => new Map());
  const [reportedIds, setReportedIds] = useState<Set<string>>(() => new Set());

  const [uploadOpen, setUploadOpen] = useState<boolean>(false);
  const [lightboxLoadout, setLightboxLoadout] = useState<LoadoutRecord | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const headerRef = useRef<HTMLElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const gunsDropdownRef = useRef<HTMLDivElement>(null);
  const gunsTriggerRef = useRef<HTMLButtonElement>(null);
  const gunsSearchInputRef = useRef<HTMLInputElement>(null);
  const categoryDropdownRef = useRef<HTMLDivElement>(null);
  const categoryTriggerRef = useRef<HTMLButtonElement>(null);
  const selectedCategoryOptionRef = useRef<HTMLButtonElement>(null);
  const mobileFiltersRef = useRef<HTMLDivElement>(null);
  const mobileFiltersTriggerRef = useRef<HTMLElement | null>(null);
  const mobileGunsSectionRef = useRef<HTMLDivElement>(null);
  const mobileCategorySectionRef = useRef<HTMLDivElement>(null);
  const mobileGunSearchInputRef = useRef<HTMLInputElement>(null);
  const pendingUpvotesRef = useRef<Set<string>>(new Set());
  const feedRequestQueueRef = useRef(Promise.resolve());
  const pendingReportsRef = useRef<Set<string>>(new Set());

  const pushToast = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.filter((t) => t.message !== message).slice(-3), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  // Stable identities: both dialogs key their focus handling on onClose.
  const closeLightbox = useCallback(() => setLightboxLoadout(null), []);
  const closeUpload = useCallback(() => setUploadOpen(false), []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setReportedIds(readIdSet(REPORTED_STORAGE_KEY));
    });
    return () => {
      active = false;
    };
  }, []);

  const enqueueFeedRequest = useCallback((request: () => Promise<void>) => {
    const next = feedRequestQueueRef.current.then(request);
    feedRequestQueueRef.current = next.catch(() => {});
    return next;
  }, []);

  const fetchLoadouts = useCallback(
    (isManualRefresh = false, signal?: AbortSignal) =>
      enqueueFeedRequest(async () => {
        if (signal?.aborted) return;
        if (isManualRefresh) {
          setRefreshing(true);
        }
        setFetchError(null);
        let likedIds = readIdSet(UPVOTED_STORAGE_KEY);

        try {
          const res = await fetch('/api/loadouts', { cache: 'no-store', signal });
          const data = await res.json().catch(() => ({}));
          if (signal?.aborted) return;
          if (!res.ok) {
            throw new Error(data.error || 'Failed to fetch community loadouts.');
          }
          if (Array.isArray(data.likedIds)) {
            likedIds = new Set(
              data.likedIds.filter((id: unknown): id is string => typeof id === 'string')
            );
            writeIdSet(UPVOTED_STORAGE_KEY, likedIds);
          }
          if (isManualRefresh || initialLoadouts === undefined) {
            setLoadouts(Array.isArray(data.loadouts) ? data.loadouts : []);
            if (Array.isArray(data.weapons) && data.weapons.length > 0) {
              setWeapons(data.weapons as EffectiveWeaponItem[]);
            }
            if (typeof data.visionConfigured === 'boolean') {
              setVisionConfigured(data.visionConfigured);
            }
          }
          if (isManualRefresh) pushToast('Loadout feed synced', 'success');
        } catch (err) {
          if (signal?.aborted) return;
          const msg = err instanceof Error ? err.message : 'Unable to reach loadout server.';
          if (isManualRefresh || initialLoadouts === undefined) setFetchError(msg);
          if (isManualRefresh) pushToast(msg, 'error');
        } finally {
          if (!signal?.aborted) {
            setUpvotedIds(likedIds);
            setLikesReady(true);
            setLoading(false);
            setRefreshing(false);
          }
        }
      }),
    [enqueueFeedRequest, initialLoadouts, pushToast]
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchLoadouts(false, controller.signal);
    return () => controller.abort();
  }, [fetchLoadouts]);

  useEffect(() => {
    if (!openFilter) return;

    const dropdownRef = openFilter === 'guns' ? gunsDropdownRef : categoryDropdownRef;
    const triggerRef = openFilter === 'guns' ? gunsTriggerRef : categoryTriggerRef;
    const firstFocusRef = openFilter === 'guns' ? gunsSearchInputRef : selectedCategoryOptionRef;
    const rafId = window.requestAnimationFrame(() => firstFocusRef.current?.focus());

    function onPointerDown(e: PointerEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpenFilter(null);
        setGunSearchQuery('');
      }
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpenFilter(null);
        setGunSearchQuery('');
        triggerRef.current?.focus();
      }
    }

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openFilter]);

  useEffect(() => {
    if (!mobileFiltersOpen) return;

    const releaseScrollLock = lockBodyScroll();

    // The sheet is hidden from md up, so close it there or its lock and trap would linger
    const desktopQuery = window.matchMedia('(min-width: 768px)');
    const closeOnDesktop = () => {
      if (!desktopQuery.matches) return;
      setMobileFiltersOpen(false);
      // The mobile trigger is hidden here, so hand focus to its desktop counterpart
      gunsTriggerRef.current?.focus({ preventScroll: true });
    };
    desktopQuery.addEventListener('change', closeOnDesktop);

    const rafId = window.requestAnimationFrame(() => {
      if (mobileFilterSection === 'guns') {
        mobileGunsSectionRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
        mobileGunSearchInputRef.current?.focus();
      } else if (mobileFilterSection === 'categories') {
        mobileCategorySectionRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
        mobileFiltersRef.current?.focus();
      } else {
        mobileFiltersRef.current?.focus();
      }
    });

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMobileFiltersOpen(false);
        return;
      }
      if (mobileFiltersRef.current) trapTabKey(e, mobileFiltersRef.current);
    }

    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseScrollLock();
      desktopQuery.removeEventListener('change', closeOnDesktop);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      const trigger = mobileFiltersTriggerRef.current;
      if (trigger && trigger.isConnected) {
        trigger.focus();
      }
      mobileFiltersTriggerRef.current = null;
    };
  }, [mobileFiltersOpen, mobileFilterSection]);

  const weaponBySlug = useMemo(() => new Map(weapons.map((w) => [w.slug, w])), [weapons]);

  const { buildCountBySlug, buildCountByCategory } = useMemo(() => {
    const bySlug = new Map<string, number>();
    const byCategory = new Map<CategoryFilter, number>();
    for (const item of loadouts) {
      if (modeFilter !== 'ALL' && item.mode !== modeFilter) continue;
      if (mpSubModeFilter !== 'ALL' && (item.mode !== 'MP' || item.mpSubMode !== mpSubModeFilter)) {
        continue;
      }
      bySlug.set(item.weaponSlug, (bySlug.get(item.weaponSlug) ?? 0) + 1);
      byCategory.set(item.weaponClass, (byCategory.get(item.weaponClass) ?? 0) + 1);
      byCategory.set('ALL', (byCategory.get('ALL') ?? 0) + 1);
    }
    return { buildCountBySlug: bySlug, buildCountByCategory: byCategory };
  }, [loadouts, modeFilter, mpSubModeFilter]);

  const gunCountByCategory = useMemo(() => {
    const counts = new Map<CategoryFilter, number>([['ALL', weapons.length]]);
    for (const weapon of weapons) {
      counts.set(weapon.weaponClass, (counts.get(weapon.weaponClass) ?? 0) + 1);
    }
    return counts;
  }, [weapons]);

  const categoryGunCount = gunCountByCategory.get(categoryFilter) ?? 0;
  const categoryBuildCount = buildCountByCategory.get(categoryFilter) ?? 0;

  const filteredGunOptions = useMemo(() => {
    const qRaw = gunSearchQuery.trim().toLowerCase();
    const qNorm = normalizeSearch(qRaw);

    const matched = weapons.filter((w) => {
      if (categoryFilter !== 'ALL' && w.weaponClass !== categoryFilter) return false;
      if (!qRaw) return true;
      const rawHay = `${w.name} ${w.slug} ${w.weaponClass}`.toLowerCase();
      if (rawHay.includes(qRaw)) return true;
      return qNorm.length > 0 && normalizeSearch(rawHay).includes(qNorm);
    });

    return [...matched].sort((a, b) => {
      if (!qRaw) {
        if (a.slug === 'signal-50' && b.slug !== 'signal-50') return -1;
        if (b.slug === 'signal-50' && a.slug !== 'signal-50') return 1;
        const countDiff = (buildCountBySlug.get(b.slug) ?? 0) - (buildCountBySlug.get(a.slug) ?? 0);
        if (countDiff !== 0) return countDiff;
        return a.name.localeCompare(b.name);
      }

      const aNorm = normalizeSearch(a.name);
      const bNorm = normalizeSearch(b.name);
      const aStarts = qNorm.length > 0 && aNorm.startsWith(qNorm) ? 1 : 0;
      const bStarts = qNorm.length > 0 && bNorm.startsWith(qNorm) ? 1 : 0;
      if (bStarts !== aStarts) return bStarts - aStarts;
      if (a.slug === 'signal-50' && b.slug !== 'signal-50') return -1;
      if (b.slug === 'signal-50' && a.slug !== 'signal-50') return 1;
      const countDiff = (buildCountBySlug.get(b.slug) ?? 0) - (buildCountBySlug.get(a.slug) ?? 0);
      if (countDiff !== 0) return countDiff;
      return a.name.localeCompare(b.name);
    });
  }, [weapons, categoryFilter, gunSearchQuery, buildCountBySlug]);

  const activeWeaponInfo = useMemo(() => {
    if (!selectedWeaponSlug) return null;
    const effective = weaponBySlug.get(selectedWeaponSlug);
    if (effective) return effective.name;
    const cat = findWeaponBySlug(selectedWeaponSlug);
    if (cat) return cat.name;
    const match = loadouts.find((l) => l.weaponSlug === selectedWeaponSlug);
    return match?.weaponName ?? selectedWeaponSlug.toUpperCase();
  }, [selectedWeaponSlug, weaponBySlug, loadouts]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      modeFilter !== 'ALL' ||
      mpSubModeFilter !== 'ALL' ||
      categoryFilter !== 'ALL' ||
      selectedWeaponSlug
  );

  const activeFilterCount =
    (modeFilter !== 'ALL' ? 1 : 0) +
    (mpSubModeFilter !== 'ALL' ? 1 : 0) +
    (categoryFilter !== 'ALL' ? 1 : 0) +
    (selectedWeaponSlug ? 1 : 0) +
    (sortBy !== 'trending' ? 1 : 0);

  const sndSubMeta = useMemo(() => MP_SUB_MODES.find((m) => m.value === 'snd'), []);

  const filteredLoadouts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qNorm = normalizeSearch(q);
    const list = loadouts.filter((item) => {
      if (modeFilter !== 'ALL' && item.mode !== modeFilter) return false;
      if (mpSubModeFilter !== 'ALL') {
        if (item.mode !== 'MP' || item.mpSubMode !== mpSubModeFilter) return false;
      }
      if (categoryFilter !== 'ALL' && item.weaponClass !== categoryFilter) return false;
      if (selectedWeaponSlug && item.weaponSlug !== selectedWeaponSlug) return false;

      if (q) {
        const subMeta =
          item.mode === 'MP' && item.mpSubMode
            ? MP_SUB_MODES.find((m) => m.value === item.mpSubMode)
            : undefined;
        const haystack = [
          item.weaponName,
          item.weaponSlug,
          item.title,
          item.creatorName,
          item.creatorUid ?? '',
          item.tiktokHandle ?? '',
          item.instagramHandle ?? '',
          item.weaponClass,
          item.playstyle,
          GAME_MODE_META[item.mode].label,
          subMeta?.label ?? '',
          subMeta?.shortLabel ?? '',
          ...item.attachments.map((a) => a.name),
        ]
          .join(' ')
          .toLowerCase();
        const matchesRaw = haystack.includes(q);
        const matchesNorm = qNorm.length > 0 && normalizeSearch(haystack).includes(qNorm);
        if (!matchesRaw && !matchesNorm) return false;
      }
      return true;
    });

    return list
      .map((item) => {
        const liked = optimisticLikes.get(item.id);
        return liked === undefined
          ? item
          : { ...item, upvotes: Math.max(0, item.upvotes + (liked ? 1 : -1)) };
      })
      .sort((a, b) => {
        if (sortBy === 'top') {
          if (b.upvotes !== a.upvotes) return b.upvotes - a.upvotes;
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        }
        if (sortBy === 'newest') {
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        }
        const diff = trendingScore(b) - trendingScore(a);
        if (Math.abs(diff) > 0.001) return diff;
        return b.upvotes - a.upvotes;
      });
  }, [
    loadouts,
    modeFilter,
    mpSubModeFilter,
    categoryFilter,
    selectedWeaponSlug,
    searchQuery,
    sortBy,
    optimisticLikes,
  ]);

  const sortLabel = SORT_OPTIONS.find((option) => option.id === sortBy)?.label;

  function openMobileFilters(section: 'all' | 'guns' | 'categories' = 'all') {
    mobileFiltersTriggerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpenFilter(null);
    setGunSearchQuery('');
    if (activeTab !== 'loadouts') setActiveTab('loadouts');
    setMobileFilterSection(section);
    setMobileFiltersOpen(true);
  }

  function cycleMobileSort() {
    setSortBy((prev) => (prev === 'trending' ? 'top' : prev === 'top' ? 'newest' : 'trending'));
  }

  function resetAllFilters() {
    setSearchQuery('');
    setModeFilter('ALL');
    setMpSubModeFilter('ALL');
    setCategoryFilter('ALL');
    setSelectedWeaponSlug(null);
    setSortBy('trending');
  }

  function handleCategoryFilterChange(category: CategoryFilter) {
    setCategoryFilter(category);
    setOpenFilter(null);
    if (
      category !== 'ALL' &&
      selectedWeaponSlug &&
      weaponBySlug.get(selectedWeaponSlug)?.weaponClass !== category
    ) {
      setSelectedWeaponSlug(null);
    }
    if (!mobileFiltersOpen) {
      categoryTriggerRef.current?.focus();
    }
  }

  function handleModeFilterChange(nextMode: ModeFilter) {
    setModeFilter(nextMode);
    if (nextMode !== 'MP') {
      setMpSubModeFilter('ALL');
    }
    if (activeTab !== 'loadouts') setActiveTab('loadouts');
  }

  function handleMpSubModeFilterChange(nextSub: MpSubModeFilter) {
    setMpSubModeFilter(nextSub);
    if (nextSub !== 'ALL' && modeFilter !== 'MP') {
      setModeFilter('MP');
    }
  }

  async function handleUpvote(id: string) {
    if (!likesReady || pendingUpvotesRef.current.has(id)) return;
    const shouldLike = !upvotedIds.has(id);
    pendingUpvotesRef.current.add(id);
    setOptimisticLikes((prev) => new Map(prev).set(id, shouldLike));

    await enqueueFeedRequest(async () => {
      try {
        const res = await fetch(`/api/loadouts/${encodeURIComponent(id)}/upvote`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: shouldLike ? 'like' : 'unlike' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || typeof data.liked !== 'boolean' || data.loadout?.id !== id) {
          throw new Error(
            formatServerErrorMessage(
              res,
              data.error,
              res.status === 429 ? 'Rate limit reached for likes.' : 'Could not update like.'
            )
          );
        }

        const liked: boolean = data.liked;
        const loadout: LoadoutRecord = data.loadout;
        setUpvotedIds((prev) => updateIdMembership(prev, id, liked));
        writeIdSet(
          UPVOTED_STORAGE_KEY,
          updateIdMembership(readIdSet(UPVOTED_STORAGE_KEY), id, liked)
        );
        setLoadouts((prev) => prev.map((item) => (item.id === id ? loadout : item)));
        pushToast(liked ? 'Liked build' : 'Removed like', 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not update like.', 'error');
      } finally {
        pendingUpvotesRef.current.delete(id);
        setOptimisticLikes((prev) => {
          const next = new Map(prev);
          next.delete(id);
          return next;
        });
      }
    });
  }

  async function handleReport(id: string) {
    if (pendingReportsRef.current.has(id)) return;
    if (reportedIds.has(id)) {
      pushToast('Already flagged for moderator review', 'info');
      return;
    }

    pendingReportsRef.current.add(id);

    setReportedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });

    try {
      const res = await fetch(`/api/loadouts/${encodeURIComponent(id)}/report`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = formatServerErrorMessage(
          res,
          data.error,
          res.status === 429 ? 'Rate limit reached for reports.' : 'Report failed.'
        );
        throw new Error(errMsg);
      }

      writeIdSet(
        REPORTED_STORAGE_KEY,
        updateIdMembership(readIdSet(REPORTED_STORAGE_KEY), id, true)
      );
      setLoadouts((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                reports: typeof data.reports === 'number' ? data.reports : item.reports + 1,
              }
            : item
        )
      );
      pushToast('Build flagged for moderation review', 'info');
    } catch (err) {
      setReportedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      pushToast(err instanceof Error ? err.message : 'Could not submit report.', 'error');
    } finally {
      pendingReportsRef.current.delete(id);
    }
  }

  function handleSelectWeaponFromMeta(weaponSlug: string, mode: GameMode) {
    setSelectedWeaponSlug(weaponSlug);
    setModeFilter(mode);
    setMpSubModeFilter('ALL');
    setCategoryFilter('ALL');
    setSearchQuery('');
    setActiveTab('loadouts');

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    window.setTimeout(() => {
      const anchor = resultsRef.current;
      if (!anchor) return;
      const headerHeight = headerRef.current?.getBoundingClientRect().height ?? 80;
      const targetTop = Math.max(
        0,
        anchor.getBoundingClientRect().top + window.scrollY - headerHeight - 20
      );
      window.scrollTo({
        top: targetTop,
        behavior: prefersReduced ? 'auto' : 'smooth',
      });
    }, 60);
  }

  function handleLoadoutCreated(newLoadout: LoadoutRecord) {
    setLoadouts((prev) => [newLoadout, ...prev.filter((item) => item.id !== newLoadout.id)]);
    setFetchError(null);
    setActiveTab('loadouts');
    setSearchQuery('');
    setSelectedWeaponSlug(null);
    if (modeFilter !== 'ALL' && modeFilter !== newLoadout.mode) {
      setModeFilter('ALL');
    }
    if (mpSubModeFilter !== 'ALL' && newLoadout.mpSubMode !== mpSubModeFilter) {
      setMpSubModeFilter('ALL');
    }
    if (categoryFilter !== 'ALL' && newLoadout.weaponClass !== categoryFilter) {
      setCategoryFilter('ALL');
    }
    pushToast(`${newLoadout.weaponName} loadout published`, 'success');
  }

  const showStandaloneNetworkError = Boolean(fetchError && loadouts.length === 0 && !loading);
  const spotlight =
    !loading && !hasActiveFilters && sortBy === 'trending' ? filteredLoadouts[0] : undefined;

  function metaTierFor(loadout: LoadoutRecord): MetaTier | null {
    const weapon = weaponBySlug.get(loadout.weaponSlug);
    const tier = weapon
      ? loadout.mode === 'BR'
        ? weapon.brTier
        : weapon.mpTier === 'S' || weapon.mpScrimTier === 'S'
          ? 'S'
          : 'OFF'
      : loadout.isFeaturedMeta
        ? 'S'
        : 'OFF';
    return tier === 'S' ? 'S' : null;
  }

  function renderCard(loadout: LoadoutRecord, isSpotlight = false) {
    return (
      <WarzoneLoadoutCard
        spotlight={isSpotlight}
        loadout={loadout}
        metaTier={metaTierFor(loadout)}
        upvoted={optimisticLikes.get(loadout.id) ?? upvotedIds.has(loadout.id)}
        likeDisabled={!likesReady || optimisticLikes.has(loadout.id)}
        reported={reportedIds.has(loadout.id)}
        onUpvote={(id) => void handleUpvote(id)}
        onReport={(id) => void handleReport(id)}
        onCopyUid={(_uid, creatorName) => pushToast(`Copied ${creatorName}'s CODM UID`, 'success')}
        onCopyError={(message) => pushToast(message, 'error')}
        onInspectLoadout={setLightboxLoadout}
      />
    );
  }

  function pickDesktopGun(slug: string | null) {
    setSelectedWeaponSlug(slug);
    setOpenFilter(null);
    setGunSearchQuery('');
    gunsTriggerRef.current?.focus();
  }

  const gunSearchPlaceholder =
    categoryFilter === 'ALL' ? 'Search guns, try Signal 50' : `Search ${categoryFilter} guns`;

  return (
    <div className="armory-grid safe-page min-h-dvh bg-canvas text-ink">
      <header
        ref={headerRef}
        className="safe-header sticky top-0 z-30 border-b border-line bg-canvas"
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded focus:bg-ink focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-canvas"
        >
          Skip to content
        </a>

        <div className="mx-auto max-w-7xl px-4 py-2 sm:px-6 md:py-0 lg:px-8">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 md:flex md:h-16 md:gap-6">
            <button
              type="button"
              onClick={() => {
                setActiveTab('loadouts');
                resetAllFilters();
              }}
              className="btn-tactile font-display inline-flex min-h-11 shrink-0 items-center gap-1.5 justify-self-start text-[1.375rem] leading-none text-ink"
            >
              <span className="font-bold">CODM</span>
              <span className="font-medium">Loadouts</span>
            </button>

            <nav aria-label="Primary views" className="hidden h-full items-stretch gap-1 md:flex">
              {PRIMARY_TABS.map(({ id, label }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setOpenFilter(null);
                      setActiveTab(id);
                    }}
                    aria-current={active ? 'page' : undefined}
                    className={`border-y-2 border-t-transparent px-3 text-sm font-semibold whitespace-nowrap focus-visible:-outline-offset-4! ${
                      active
                        ? 'border-b-gold text-ink'
                        : 'border-b-transparent text-muted hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </nav>

            <div className="flex shrink-0 items-center gap-2 md:hidden">
              <ThemeToggle />
              <button
                type="button"
                onClick={() => openMobileFilters('all')}
                aria-label={
                  activeFilterCount > 0 ? `Open filters, ${activeFilterCount} active` : 'Open filters'
                }
                aria-expanded={mobileFiltersOpen}
                className={`${chipBase} ${activeFilterCount > 0 ? chipOn : chipOff}`}
              >
                <SlidersHorizontal className="size-4 shrink-0" aria-hidden="true" />
                Filters
                {activeFilterCount > 0 && <span className="tabular-nums">{activeFilterCount}</span>}
              </button>
            </div>

            <div
              className={`relative col-span-2 min-w-0 md:ml-auto md:block md:w-full md:max-w-sm ${
                activeTab === 'meta' ? 'hidden' : ''
              }`}
            >
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                enterKeyHint="search"
                autoCapitalize="none"
                autoCorrect="off"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (activeTab !== 'loadouts') setActiveTab('loadouts');
                }}
                placeholder="Search guns, skins, creators"
                aria-label="Search loadouts"
                className={inputBase}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className={inputClear}
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="hidden shrink-0 items-center gap-2 md:flex">
              <ThemeToggle />
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded bg-gold px-4 text-sm font-bold text-[#09090B] hover:bg-[#FBBF24]"
              >
                <Plus className="size-4" aria-hidden="true" />
                Upload
              </button>
            </div>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 md:pt-8 lg:px-8">
        {fetchError && !showStandaloneNetworkError && (
          <div
            role="alert"
            className="mb-5 flex flex-col gap-3 rounded-md border border-bad bg-surface p-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="flex items-start gap-2.5 text-sm font-medium text-ink">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden="true" />
              {fetchError}
            </p>
            <button
              type="button"
              onClick={() => void fetchLoadouts(true)}
              disabled={refreshing}
              className={`${chipBase} ${chipOff} justify-center disabled:opacity-60`}
            >
              <RefreshCw
                className={`size-4 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Retry
            </button>
          </div>
        )}

        {activeTab === 'loadouts' ? (
          <div ref={resultsRef} id="loadout-results" className="space-y-4 md:space-y-5">
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2 md:min-h-[3.375rem]">
              <div className="flex items-baseline gap-3">
                <h1 className="font-display text-3xl leading-none font-bold text-ink md:text-4xl">
                  Armory
                </h1>
                {!loading && !showStandaloneNetworkError && (
                  <span role="status" className="text-sm text-muted tabular-nums">
                    {filteredLoadouts.length} {filteredLoadouts.length === 1 ? 'build' : 'builds'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded px-3 text-sm font-semibold text-muted hover:bg-raised hover:text-ink"
                  >
                    <RotateCcw className="size-4" aria-hidden="true" />
                    Reset filters
                  </button>
                )}
                <div
                  role="group"
                  aria-label="Sort loadouts"
                  className="hidden gap-1 rounded border border-line bg-surface p-1 md:flex"
                >
                  {SORT_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={sortBy === option.id}
                      onClick={() => setSortBy(option.id)}
                      className={`${segBase} ${sortBy === option.id ? segOn : segOff}`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Mobile quick filter strip */}
            <div
              role="region"
              aria-label="Quick loadout filters"
              className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 py-0.5 sm:-mx-6 sm:px-6 md:hidden"
            >
              <button
                type="button"
                aria-pressed={modeFilter === 'ALL'}
                onClick={() => handleModeFilterChange('ALL')}
                className={`${chipBase} ${modeFilter === 'ALL' ? chipOn : chipOff}`}
              >
                All
              </button>
              {(['MP', 'BR'] as const).map((mode) => {
                const active = modeFilter === mode && mpSubModeFilter === 'ALL';
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    aria-label={GAME_MODE_META[mode].label}
                    onClick={() => {
                      handleModeFilterChange(mode);
                      setMpSubModeFilter('ALL');
                    }}
                    className={`${chipBase} ${active ? chipOn : chipOff}`}
                  >
                    <ModeIcon src={GAME_MODE_META[mode].icon} className="h-4" />
                    {mode}
                  </button>
                );
              })}
              {sndSubMeta && (
                <button
                  type="button"
                  aria-pressed={mpSubModeFilter === 'snd'}
                  onClick={() =>
                    handleMpSubModeFilterChange(mpSubModeFilter === 'snd' ? 'ALL' : 'snd')
                  }
                  className={`${chipBase} ${mpSubModeFilter === 'snd' ? chipOn : chipOff}`}
                >
                  <ModeIcon src={sndSubMeta.icon} />
                  S&amp;D
                </button>
              )}
              <button
                type="button"
                onClick={() => openMobileFilters('guns')}
                className={`${chipBase} ${selectedWeaponSlug ? chipOn : chipOff}`}
              >
                <span className="max-w-28 truncate">{activeWeaponInfo ?? 'All Guns'}</span>
                <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => openMobileFilters('categories')}
                className={`${chipBase} ${categoryFilter !== 'ALL' ? chipOn : chipOff}`}
              >
                {categoryFilter === 'ALL' ? 'Category' : categoryFilter}
                <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={cycleMobileSort}
                aria-label={`Sort: ${sortLabel}. Tap to switch sort order.`}
                className={`${chipBase} ${sortBy !== 'trending' ? chipOn : chipOff}`}
              >
                <ArrowUpDown className="size-4 shrink-0" aria-hidden="true" />
                {sortLabel}
              </button>
            </div>

            {/* Desktop filter rail */}
            <div className="relative z-20 hidden min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-line bg-surface p-1 md:flex">
              <div role="group" aria-label="Game mode filter" className="flex items-center gap-1">
                <button
                  type="button"
                  aria-pressed={modeFilter === 'ALL'}
                  onClick={() => handleModeFilterChange('ALL')}
                  className={`${segBase} ${modeFilter === 'ALL' ? segOn : segOff}`}
                >
                  All <span className="sr-only">Modes</span>
                </button>
                {(['MP', 'BR'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={modeFilter === mode}
                    aria-label={GAME_MODE_META[mode].label}
                    title={GAME_MODE_META[mode].label}
                    onClick={() => handleModeFilterChange(mode)}
                    className={`${segBase} ${modeFilter === mode ? segOn : segOff}`}
                  >
                    <ModeIcon src={GAME_MODE_META[mode].icon} className="h-4" />
                    {mode}
                  </button>
                ))}
              </div>

              {modeFilter !== 'BR' && (
                <div
                  role="group"
                  aria-label="Filter by Multiplayer sub-mode"
                  className="flex min-w-0 flex-wrap items-center gap-1 border-line xl:border-l xl:pl-3"
                >
                  <button
                    type="button"
                    aria-pressed={mpSubModeFilter === 'ALL'}
                    onClick={() => handleMpSubModeFilterChange('ALL')}
                    className={`${segBase} ${mpSubModeFilter === 'ALL' ? segOn : segOff}`}
                  >
                    All MP
                  </button>
                  {MP_SUB_MODES.map((sub) => {
                    const active = mpSubModeFilter === sub.value;
                    return (
                      <button
                        key={sub.value}
                        type="button"
                        title={sub.label}
                        aria-pressed={active}
                        onClick={() => handleMpSubModeFilterChange(sub.value)}
                        className={`${segBase} ${active ? segOn : segOff}`}
                      >
                        <ModeIcon src={sub.icon} />
                        {sub.shortLabel.replaceAll(' / ', '/')}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex min-w-0 items-center gap-1 xl:ml-auto">
                <div ref={gunsDropdownRef} className="relative flex min-w-0 items-center">
                  <button
                    ref={gunsTriggerRef}
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={gunsMenuOpen}
                    aria-controls={gunsMenuOpen ? 'all-guns-listbox' : undefined}
                    onClick={() => {
                      setOpenFilter(gunsMenuOpen ? null : 'guns');
                      setGunSearchQuery('');
                    }}
                    className={`${segBase} ${selectedWeaponSlug ? segOn : 'text-ink hover:bg-raised'}`}
                  >
                    <span className="max-w-36 truncate">{activeWeaponInfo ?? 'All Guns'}</span>
                    {!selectedWeaponSlug && (
                      <span className="text-muted tabular-nums">{categoryGunCount}</span>
                    )}
                    <ChevronDown
                      aria-hidden="true"
                      className={`size-4 shrink-0 ${gunsMenuOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {selectedWeaponSlug && (
                    <button
                      type="button"
                      onClick={() => pickDesktopGun(null)}
                      aria-label={`Clear ${activeWeaponInfo ?? 'selected gun'} filter`}
                      className={clearBtn}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  )}

                  {gunsMenuOpen && (
                    <div className={`${menuPanel} w-88`}>
                      <div className="relative mb-1.5">
                        <Search
                          aria-hidden="true"
                          className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted"
                        />
                        <input
                          ref={gunsSearchInputRef}
                          type="search"
                          value={gunSearchQuery}
                          onChange={(e) => setGunSearchQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && filteredGunOptions.length > 0) {
                              e.preventDefault();
                              pickDesktopGun(filteredGunOptions[0].slug);
                            }
                          }}
                          placeholder={gunSearchPlaceholder}
                          aria-label="Search all guns"
                          className={inputBase}
                        />
                        {gunSearchQuery && (
                          <button
                            type="button"
                            onClick={() => {
                              setGunSearchQuery('');
                              gunsSearchInputRef.current?.focus();
                            }}
                            aria-label="Clear gun search"
                            className={inputClear}
                          >
                            <X className="size-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      <div
                        id="all-guns-listbox"
                        role="listbox"
                        aria-label="Filter by weapon"
                        className="mono-scroll max-h-[min(22rem,45dvh)] overflow-y-auto"
                      >
                        <GunOptions
                          options={filteredGunOptions}
                          selectedSlug={selectedWeaponSlug}
                          modeFilter={modeFilter}
                          query={gunSearchQuery}
                          gunCount={categoryGunCount}
                          buildCount={categoryBuildCount}
                          buildCountBySlug={buildCountBySlug}
                          onPick={pickDesktopGun}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div ref={categoryDropdownRef} className="relative flex min-w-0 items-center">
                  <button
                    ref={categoryTriggerRef}
                    type="button"
                    aria-expanded={categoryMenuOpen}
                    aria-controls={categoryMenuOpen ? 'category-options' : undefined}
                    onClick={() => {
                      setOpenFilter(categoryMenuOpen ? null : 'categories');
                      setGunSearchQuery('');
                    }}
                    className={`${segBase} ${
                      categoryFilter !== 'ALL' ? segOn : 'text-ink hover:bg-raised'
                    }`}
                  >
                    {categoryFilter === 'ALL' ? 'All Categories' : categoryFilter}
                    <ChevronDown
                      aria-hidden="true"
                      className={`size-4 shrink-0 ${categoryMenuOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {categoryFilter !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => handleCategoryFilterChange('ALL')}
                      aria-label={`Clear ${categoryFilter} category filter`}
                      className={clearBtn}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  )}

                  {categoryMenuOpen && (
                    <div
                      id="category-options"
                      role="group"
                      aria-label="Filter by gun category"
                      className={`${menuPanel} mono-scroll max-h-[60dvh] w-72 overflow-y-auto`}
                    >
                      {(['ALL', ...WEAPON_CLASSES] as const).map((category) => {
                        const selected = categoryFilter === category;
                        const builds = buildCountByCategory.get(category) ?? 0;
                        return (
                          <button
                            key={category}
                            ref={selected ? selectedCategoryOptionRef : undefined}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => handleCategoryFilterChange(category)}
                            className={`${optionBase} ${selected ? optionOn : optionOff}`}
                          >
                            <span className="font-semibold">
                              {category === 'ALL' ? 'All Categories' : category}
                            </span>
                            <span
                              className={`text-[13px] tabular-nums ${selected ? '' : 'text-muted'}`}
                            >
                              {gunCountByCategory.get(category) ?? 0} guns, {builds}{' '}
                              {builds === 1 ? 'build' : 'builds'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {spotlight && <div className="hidden md:block">{renderCard(spotlight, true)}</div>}

            {loading ? (
              <div className="grid grid-cols-1 gap-4 md:gap-5 lg:grid-cols-2">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <LoadoutCardSkeleton key={idx} />
                ))}
              </div>
            ) : showStandaloneNetworkError ? (
              <div
                role="alert"
                className="flex flex-col items-center rounded-md border border-bad bg-surface px-6 py-16 text-center"
              >
                <AlertTriangle className="size-7 text-bad" aria-hidden="true" />
                <h2 className="font-display mt-3 text-xl font-bold text-balance text-ink">
                  Could not load community builds
                </h2>
                <p className="mt-1 max-w-md text-sm text-pretty text-muted">{fetchError}</p>
                <button
                  type="button"
                  onClick={() => void fetchLoadouts(true)}
                  disabled={refreshing}
                  className={`${solidBtn} mt-5 disabled:opacity-60`}
                >
                  <RefreshCw
                    className={`size-4 ${refreshing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  Retry
                </button>
              </div>
            ) : filteredLoadouts.length === 0 ? (
              <div className="flex flex-col items-center rounded-md border border-line bg-surface px-6 py-16 text-center">
                <h2 className="font-display text-xl font-bold text-balance text-ink">
                  {hasActiveFilters ? 'No builds match these filters' : 'The armory is empty'}
                </h2>
                <p className="mt-1 max-w-md text-sm text-pretty text-muted">
                  {hasActiveFilters
                    ? 'Try another mode or gun, or upload the first build for this setup.'
                    : 'Upload a Gunsmith screenshot to publish the first build.'}
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className={`${chipBase} ${chipOff}`}
                    >
                      <RotateCcw className="size-4" aria-hidden="true" />
                      Reset filters
                    </button>
                  )}
                  <button type="button" onClick={() => setUploadOpen(true)} className={solidBtn}>
                    <Plus className="size-4" aria-hidden="true" />
                    Upload loadout
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:gap-5 lg:grid-cols-2">
                {filteredLoadouts.map((loadout) => (
                  <div
                    key={loadout.id}
                    className={spotlight?.id === loadout.id ? 'min-w-0 md:hidden' : 'min-w-0'}
                  >
                    {renderCard(loadout)}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <MetaTierView
            loadouts={loadouts}
            weapons={weapons}
            onSelectWeapon={handleSelectWeaponFromMeta}
          />
        )}
      </main>

      {/* Mobile bottom dock */}
      <nav
        aria-label="Mobile views"
        className="safe-dock fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface md:hidden"
      >
        <div className="mx-auto grid h-16 max-w-md grid-cols-[1fr_auto_1fr] items-stretch">
          <button
            type="button"
            onClick={() => {
              setOpenFilter(null);
              setActiveTab('loadouts');
            }}
            aria-current={activeTab === 'loadouts' ? 'page' : undefined}
            className={`${dockTab} ${activeTab === 'loadouts' ? dockOn : dockOff}`}
          >
            <Crosshair className="size-5" aria-hidden="true" />
            Armory
          </button>
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="btn-tactile my-2 inline-flex items-center justify-center gap-1.5 rounded bg-gold px-5 text-sm font-bold text-[#09090B]"
          >
            <Plus className="size-4" aria-hidden="true" />
            Upload
          </button>
          <button
            type="button"
            onClick={() => {
              setOpenFilter(null);
              setMobileFiltersOpen(false);
              setActiveTab('meta');
            }}
            aria-current={activeTab === 'meta' ? 'page' : undefined}
            className={`${dockTab} ${activeTab === 'meta' ? dockOn : dockOff}`}
          >
            <Trophy className="size-5" aria-hidden="true" />
            Meta
          </button>
        </div>
      </nav>

      {/* Mobile filter sheet */}
      {mobileFiltersOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/70 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-filters-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileFiltersOpen(false);
          }}
        >
          <div
            ref={mobileFiltersRef}
            tabIndex={-1}
            className="sheet-panel flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-lg border-t border-line bg-surface focus:outline-none"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line py-2 pr-2 pl-4">
              <h2
                id="mobile-filters-title"
                className="font-display text-xl font-bold text-ink"
              >
                Filters
              </h2>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                aria-label="Close filters"
                className={clearBtn}
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>

            <div className="sheet-scroll flex-1 space-y-6 overflow-y-auto p-4">
              <div className="space-y-2">
                <h3 className={sheetLabel}>Sort by</h3>
                <div role="group" aria-label="Sort loadouts" className="grid grid-cols-3 gap-2">
                  {SORT_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={sortBy === option.id}
                      onClick={() => setSortBy(option.id)}
                      className={`${chipBase} justify-center ${
                        sortBy === option.id ? chipOn : chipOff
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h3 className={sheetLabel}>Game mode</h3>
                <div role="group" aria-label="Filter by game mode" className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    aria-pressed={modeFilter === 'ALL'}
                    onClick={() => handleModeFilterChange('ALL')}
                    className={`${chipBase} justify-center ${
                      modeFilter === 'ALL' ? chipOn : chipOff
                    }`}
                  >
                    All
                  </button>
                  {(['MP', 'BR'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={modeFilter === mode}
                      aria-label={GAME_MODE_META[mode].label}
                      onClick={() => handleModeFilterChange(mode)}
                      className={`${chipBase} justify-center ${
                        modeFilter === mode ? chipOn : chipOff
                      }`}
                    >
                      <ModeIcon src={GAME_MODE_META[mode].icon} className="h-4" />
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {modeFilter !== 'BR' && (
                <div className="space-y-2">
                  <h3 className={sheetLabel}>MP mode</h3>
                  <div
                    role="group"
                    aria-label="Filter by Multiplayer sub-mode"
                    className="grid grid-cols-2 gap-2"
                  >
                    <button
                      type="button"
                      aria-pressed={mpSubModeFilter === 'ALL'}
                      onClick={() => handleMpSubModeFilterChange('ALL')}
                      className={`${chipBase} ${mpSubModeFilter === 'ALL' ? chipOn : chipOff}`}
                    >
                      All MP modes
                    </button>
                    {MP_SUB_MODES.map((sub) => {
                      const active = mpSubModeFilter === sub.value;
                      return (
                        <button
                          key={sub.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleMpSubModeFilterChange(sub.value)}
                          className={`${chipBase} min-w-0 ${active ? chipOn : chipOff}`}
                        >
                          <ModeIcon src={sub.icon} className="h-3" />
                          <span className="truncate text-[13px]">
                            {sub.shortLabel.replaceAll(' / ', '/')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div ref={mobileGunsSectionRef} className="scroll-mt-4 space-y-2">
                <h3 className={sheetLabel}>Gun</h3>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted"
                  />
                  <input
                    ref={mobileGunSearchInputRef}
                    type="search"
                    enterKeyHint="search"
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={gunSearchQuery}
                    onChange={(e) => setGunSearchQuery(e.target.value)}
                    placeholder={gunSearchPlaceholder}
                    aria-label="Search all guns"
                    className={inputBase}
                  />
                  {gunSearchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setGunSearchQuery('');
                        mobileGunSearchInputRef.current?.focus();
                      }}
                      aria-label="Clear gun search"
                      className={inputClear}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div
                  role="listbox"
                  aria-label="Choose weapon"
                  className="sheet-scroll max-h-64 overflow-y-auto rounded border border-line bg-canvas p-1"
                >
                  <GunOptions
                    options={filteredGunOptions}
                    selectedSlug={selectedWeaponSlug}
                    modeFilter={modeFilter}
                    query={gunSearchQuery}
                    gunCount={categoryGunCount}
                    buildCount={categoryBuildCount}
                    buildCountBySlug={buildCountBySlug}
                    onPick={setSelectedWeaponSlug}
                  />
                </div>
              </div>

              <div ref={mobileCategorySectionRef} className="scroll-mt-4 space-y-2">
                <h3 className={sheetLabel}>Category</h3>
                <div
                  role="group"
                  aria-label="Filter by weapon category"
                  className="grid grid-cols-2 gap-2"
                >
                  {(['ALL', ...WEAPON_CLASSES] as const).map((category) => {
                    const selected = categoryFilter === category;
                    return (
                      <button
                        key={category}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => handleCategoryFilterChange(category)}
                        className={`${chipBase} justify-between ${selected ? chipOn : chipOff}`}
                      >
                        <span className="truncate">{category === 'ALL' ? 'All' : category}</span>
                        <span className="text-[13px] font-medium tabular-nums">
                          {buildCountByCategory.get(category) ?? 0}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="safe-bottom flex shrink-0 items-center gap-2 border-t border-line px-4 pt-3">
              {(hasActiveFilters || sortBy !== 'trending') && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className={`${chipBase} ${chipOff} px-4`}
                >
                  <RotateCcw className="size-4" aria-hidden="true" />
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className={`${solidBtn} flex-1`}
              >
                Show {filteredLoadouts.length} {filteredLoadouts.length === 1 ? 'build' : 'builds'}
              </button>
            </div>
          </div>
        </div>
      )}

      {lightboxLoadout && (
        <LoadoutLightbox
          loadout={lightboxLoadout}
          metaTier={metaTierFor(lightboxLoadout)}
          onClose={closeLightbox}
          onCopyUid={(creatorName) => pushToast(`Copied ${creatorName}'s CODM UID`, 'success')}
          onCopyError={(message) => pushToast(message, 'error')}
        />
      )}

      <UploadLoadoutModal
        open={uploadOpen}
        visionConfigured={visionConfigured}
        onClose={closeUpload}
        onCreated={handleLoadoutCreated}
      />

      {/* Drops behind the filter sheet so it never covers filter options */}
      <div
        aria-live="polite"
        className={`safe-toast-dock pointer-events-none fixed right-4 left-4 flex flex-col items-end gap-2 sm:left-auto sm:w-88 ${
          mobileFiltersOpen ? 'z-40' : 'z-50'
        }`}
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast-enter pointer-events-auto flex w-full max-md:not-last:hidden items-center gap-2.5 rounded border bg-raised pl-3.5 text-sm font-medium text-ink shadow-lg ${
              t.tone === 'error' ? 'border-bad' : 'border-edge'
            }`}
          >
            {t.tone === 'success' && (
              <Check className="size-4 shrink-0 text-good" aria-hidden="true" />
            )}
            {t.tone === 'error' && (
              <AlertTriangle className="size-4 shrink-0 text-bad" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1 py-2.5 leading-snug break-words">{t.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss notification"
              className={clearBtn}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
