'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  ChevronDown,
  Copy,
  Crosshair,
  Hash,
  Layers,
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
  formatLoadoutSubtitle,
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
import { MetaTierView } from './MetaTierView';
import { lockBodyScroll } from './scrollLock';
import { ThemeToggle } from './ThemeToggle';
import { UploadLoadoutModal } from './UploadLoadoutModal';
import { WarzoneLoadoutCard, copyTextWithFallback } from './WarzoneLoadoutCard';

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
  initialStorageMode?: 'supabase' | 'local';
  initialVisionConfigured?: boolean;
}

const UPVOTED_STORAGE_KEY = 'codm_upvoted_loadouts_v1';
const REPORTED_STORAGE_KEY = 'codm_reported_loadouts_v1';

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null || el.getClientRects().length > 0
  );
}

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

function formatCleanHeading(weaponName: string, title: string): string {
  const cleanWeapon = weaponName.trim();
  const subtitle = formatLoadoutSubtitle(cleanWeapon, title);
  return subtitle ? `${cleanWeapon} / ${subtitle}` : cleanWeapon;
}

function TikTokGlyph({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
    </svg>
  );
}

function InstagramGlyph({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

function LoadoutCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="min-w-0 overflow-hidden rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] dark:border-[#27272A] dark:bg-[#111114]"
    >
      <div className="aspect-[20/9] animate-pulse bg-[#F4F4F5] dark:bg-[#18181B]" />
      <div className="space-y-3 p-4 sm:p-5">
        <div className="h-6 w-36 animate-pulse rounded-md bg-[#F4F4F5] dark:bg-[#18181B]" />
        <div className="grid grid-cols-2 gap-1.5">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="h-7 animate-pulse rounded-lg bg-[#F4F4F5] dark:bg-[#18181B]" />
          ))}
        </div>
        <div className="h-10 animate-pulse rounded-lg bg-[#F4F4F5] dark:bg-[#18181B]" />
      </div>
    </div>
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
  const [lightboxCopied, setLightboxCopied] = useState<boolean>(false);
  const [lightboxUidCopied, setLightboxUidCopied] = useState<boolean>(false);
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
  const lightboxRef = useRef<HTMLDivElement>(null);
  const lightboxTriggerRef = useRef<HTMLElement | null>(null);
  const pendingUpvotesRef = useRef<Set<string>>(new Set());
  const feedRequestQueueRef = useRef(Promise.resolve());
  const pendingReportsRef = useRef<Set<string>>(new Set());

  const pushToast = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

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

      if (e.key === 'Tab' && mobileFiltersRef.current) {
        const focusables = getFocusableElements(mobileFiltersRef.current);
        if (focusables.length === 0) {
          e.preventDefault();
          mobileFiltersRef.current.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (
            !active ||
            active === first ||
            !mobileFiltersRef.current.contains(active) ||
            active === mobileFiltersRef.current
          ) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !mobileFiltersRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseScrollLock();
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      const trigger = mobileFiltersTriggerRef.current;
      if (trigger && trigger.isConnected) {
        trigger.focus();
      }
      mobileFiltersTriggerRef.current = null;
    };
  }, [mobileFiltersOpen, mobileFilterSection]);

  useEffect(() => {
    if (!lightboxLoadout) return;

    const releaseScrollLock = lockBodyScroll();
    const rafId = window.requestAnimationFrame(() => {
      lightboxRef.current?.focus();
    });

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setLightboxLoadout(null);
        return;
      }

      if (e.key === 'Tab' && lightboxRef.current) {
        const focusables = getFocusableElements(lightboxRef.current);
        if (focusables.length === 0) {
          e.preventDefault();
          lightboxRef.current.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (
            !active ||
            active === first ||
            !lightboxRef.current.contains(active) ||
            active === lightboxRef.current
          ) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !lightboxRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseScrollLock();
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      const trigger = lightboxTriggerRef.current;
      if (trigger && trigger.isConnected) {
        trigger.focus();
      }
      lightboxTriggerRef.current = null;
    };
  }, [lightboxLoadout]);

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
          item.gunsmithCode,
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

  async function handleLightboxCopy(loadout: LoadoutRecord) {
    if (!loadout.gunsmithCode) return;
    const ok = await copyTextWithFallback(loadout.gunsmithCode);
    if (ok) {
      setLightboxCopied(true);
      pushToast(`Copied ${loadout.weaponName} code`, 'success');
      window.setTimeout(() => setLightboxCopied(false), 1800);
    } else {
      pushToast('Could not copy Gunsmith code. Please copy manually.', 'error');
    }
  }

  async function handleLightboxCopyUid(loadout: LoadoutRecord) {
    if (!loadout.creatorUid) return;
    const ok = await copyTextWithFallback(loadout.creatorUid);
    if (ok) {
      setLightboxUidCopied(true);
      pushToast(`Copied ${loadout.creatorName}'s CODM UID`, 'success');
      window.setTimeout(() => setLightboxUidCopied(false), 1800);
    } else {
      pushToast('Could not copy CODM UID. Please copy manually.', 'error');
    }
  }

  const showStandaloneNetworkError = Boolean(fetchError && loadouts.length === 0 && !loading);
  const spotlight =
    !loading && !hasActiveFilters && sortBy === 'trending' ? filteredLoadouts[0] : undefined;

  function renderCard(loadout: LoadoutRecord, isSpotlight = false) {
    const weapon = weaponBySlug.get(loadout.weaponSlug);
    const tier = weapon
      ? loadout.mode === 'BR'
        ? weapon.brTier
        : weapon.mpTier
      : loadout.isFeaturedMeta
        ? 'S'
        : 'OFF';
    const metaTier: MetaTier | null = tier === 'S' ? 'S' : null;

    return (
      <div
        key={loadout.id}
        className={!isSpotlight && spotlight?.id === loadout.id ? 'md:hidden' : 'min-w-0'}
      >
        <WarzoneLoadoutCard
          spotlight={isSpotlight}
          loadout={loadout}
          metaTier={metaTier}
          upvoted={optimisticLikes.get(loadout.id) ?? upvotedIds.has(loadout.id)}
          likeDisabled={!likesReady || optimisticLikes.has(loadout.id)}
          reported={reportedIds.has(loadout.id)}
          onUpvote={(id) => void handleUpvote(id)}
          onReport={(id) => void handleReport(id)}
          onCopyCode={(_code, weaponName) =>
            pushToast(`Copied ${weaponName} Gunsmith code`, 'success')
          }
          onCopyUid={(_uid, creatorName) =>
            pushToast(`Copied ${creatorName}'s CODM UID`, 'success')
          }
          onCopyError={(message) => pushToast(message, 'error')}
          onInspectLoadout={(item) => {
            lightboxTriggerRef.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
            setLightboxCopied(false);
            setLightboxUidCopied(false);
            setLightboxLoadout(item);
          }}
        />
      </div>
    );
  }

  const lightboxMpSubMeta =
    lightboxLoadout && lightboxLoadout.mode === 'MP' && lightboxLoadout.mpSubMode
      ? MP_SUB_MODES.find((m) => m.value === lightboxLoadout.mpSubMode)
      : undefined;

  const railBtnBase =
    'btn-tactile inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap';
  const railBtnActive =
    'bg-[#09090B] text-white dark:bg-[#FAFAFA] dark:text-[#09090B]';
  const railBtnIdle =
    'text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-[#18181B] dark:hover:text-[#FAFAFA]';

  return (
    <div className="min-h-dvh bg-[#FFFFFF] pb-28 text-[#09090B] dark:bg-[#09090B] dark:text-[#FAFAFA] md:pb-16">
      {/* Crisp Flat Editorial Sticky Header */}
      <header
        ref={headerRef}
        className="safe-header sticky top-0 z-30 border-b border-[#E4E4E7] bg-[#FFFFFF] dark:border-[#27272A] dark:bg-[#09090B]"
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[#09090B] focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white dark:focus:bg-[#FAFAFA] dark:focus:text-[#09090B]"
        >
          Skip to content
        </a>

        <div className="mx-auto max-w-7xl px-4 py-2.5 sm:px-6 md:py-0 lg:px-8">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2.5 md:flex md:h-16 md:items-center md:justify-between md:gap-4">
            {/* Left: Brand + Primary View Switcher */}
            <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-3 md:gap-5">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('loadouts');
                  resetAllFilters();
                }}
                className="btn-tactile inline-flex min-h-11 shrink-0 items-center gap-2.5 rounded-lg pr-1 text-left"
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                  <Crosshair className="size-4" aria-hidden="true" />
                </span>
                <span className="font-display text-base font-bold tracking-tight text-[#09090B] dark:text-[#FAFAFA] sm:text-lg">
                  CODM<span className="text-[#52525B] dark:text-[#A1A1AA]">Loadouts</span>
                </span>
              </button>

              <nav
                aria-label="Primary views"
                className="hidden items-center gap-1 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-1 dark:border-[#27272A] dark:bg-[#111114] md:flex"
              >
                {(['loadouts', 'meta'] as const).map((tab) => {
                  const active = activeTab === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => {
                        setOpenFilter(null);
                        setActiveTab(tab);
                      }}
                      aria-current={active ? 'page' : undefined}
                      className={`btn-tactile inline-flex min-h-8 items-center rounded-md px-3 text-xs font-semibold ${
                        active
                          ? 'bg-[#09090B] text-white dark:bg-[#FAFAFA] dark:text-[#09090B]'
                          : 'text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-[#18181B] dark:hover:text-[#FAFAFA]'
                      }`}
                    >
                      {tab === 'loadouts' ? 'Armory' : 'Meta'}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Mobile Right: Theme Toggle + Filters */}
            <div className="col-start-2 row-start-1 flex shrink-0 items-center gap-2 md:hidden">
              <ThemeToggle />
              <button
                type="button"
                onClick={() => openMobileFilters('all')}
                aria-label={
                  activeFilterCount > 0 ? `Open filters, ${activeFilterCount} active` : 'Open filters'
                }
                aria-expanded={mobileFiltersOpen}
                className={`btn-tactile inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                  activeFilterCount > 0
                    ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA]'
                }`}
              >
                <SlidersHorizontal className="size-3.5 shrink-0" />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <span className="font-mono-num inline-flex size-5 items-center justify-center rounded-md bg-white text-[10px] font-bold text-[#09090B] dark:bg-[#09090B] dark:text-[#FAFAFA]">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>

            {/* Center Search */}
            <div
              className={`relative col-span-2 row-start-2 min-w-0 md:flex-1 md:max-w-md ${
                activeTab === 'meta' ? 'hidden md:block' : 'block'
              }`}
            >
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[#71717A] dark:text-[#A1A1AA]"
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
                placeholder={`Search ${weapons.length} guns, codes, skins...`}
                aria-label="Search loadouts"
                className="armory-search min-h-11 w-full rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] pr-10 pl-10 text-base text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:bg-[#FFFFFF] focus:outline-none dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA] dark:placeholder:text-[#A1A1AA] dark:focus:border-[#FAFAFA] md:min-h-10 md:pr-9 md:text-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] md:size-7"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>

            {/* Desktop Right: Theme Toggle + Upload CTA */}
            <div className="hidden shrink-0 items-center gap-2 md:flex">
              <ThemeToggle />
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="btn-tactile inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#09090B] px-4 py-1.5 text-sm font-semibold text-white hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]"
              >
                <Plus className="size-4" />
                <span>Upload</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 md:pt-7 lg:px-8">
        {/* Inline Retryable Error Banner */}
        {fetchError && !showStandaloneNetworkError && (
          <div
            role="alert"
            className="mb-4 flex flex-col gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 dark:border-rose-500/40 dark:bg-rose-950/50 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5 text-xs font-medium text-rose-800 dark:text-rose-200 sm:text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>{fetchError}</span>
            </div>
            <button
              type="button"
              onClick={() => void fetchLoadouts(true)}
              className="btn-tactile inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-[#FFFFFF] px-3.5 text-xs font-semibold text-rose-900 hover:bg-rose-100 dark:border-rose-500/45 dark:bg-[#111114] dark:text-rose-200"
            >
              <RefreshCw className="size-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {activeTab === 'loadouts' ? (
          <div ref={resultsRef} id="loadout-results" className="space-y-4 md:space-y-6">
            {spotlight && <div className="hidden md:block">{renderCard(spotlight, true)}</div>}

            {/* Slim One-Tap Mobile Quick Filter Chip Strip (< md only) */}
            <div
              role="region"
              aria-label="Quick loadout filters"
              className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6 md:hidden"
            >
              <button
                type="button"
                aria-pressed={modeFilter === 'ALL' && mpSubModeFilter === 'ALL'}
                onClick={() => handleModeFilterChange('ALL')}
                className={`btn-tactile inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold ${
                  modeFilter === 'ALL' && mpSubModeFilter === 'ALL'
                    ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA]'
                }`}
              >
                All
              </button>

              <button
                type="button"
                aria-pressed={modeFilter === 'MP' && mpSubModeFilter === 'ALL'}
                onClick={() => {
                  setModeFilter('MP');
                  setMpSubModeFilter('ALL');
                }}
                className={`btn-tactile inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                  modeFilter === 'MP' && mpSubModeFilter === 'ALL'
                    ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA]'
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={GAME_MODE_META.MP.icon}
                  alt=""
                  className="h-3.5 w-auto shrink-0 object-contain"
                />
                <span>MP</span>
              </button>

              <button
                type="button"
                aria-pressed={modeFilter === 'BR'}
                onClick={() => handleModeFilterChange('BR')}
                className={`btn-tactile inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                  modeFilter === 'BR'
                    ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA]'
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={GAME_MODE_META.BR.icon}
                  alt=""
                  className="h-3.5 w-auto shrink-0 object-contain"
                />
                <span>BR</span>
              </button>

              {sndSubMeta && (
                <button
                  type="button"
                  aria-pressed={mpSubModeFilter === 'snd'}
                  onClick={() => {
                    if (mpSubModeFilter === 'snd') {
                      setMpSubModeFilter('ALL');
                    } else {
                      handleMpSubModeFilterChange('snd');
                    }
                  }}
                  className={`btn-tactile inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                    mpSubModeFilter === 'snd'
                      ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                      : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA]'
                  }`}
                >
                  <span
                    className={`inline-flex shrink-0 items-center justify-center rounded px-1 py-0.5 ${
                      mpSubModeFilter === 'snd'
                        ? 'bg-transparent p-0 dark:bg-[#18181B] dark:px-1 dark:py-0.5'
                        : 'bg-[#18181B] dark:bg-transparent dark:p-0'
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={sndSubMeta.icon}
                      alt=""
                      className="h-3.5 w-auto shrink-0 object-contain"
                    />
                  </span>
                  <span>S&amp;D</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => openMobileFilters('guns')}
                className={`btn-tactile inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                  selectedWeaponSlug
                    ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA]'
                }`}
              >
                <Crosshair className="size-3.5 shrink-0" />
                <span className="max-w-28 truncate">{activeWeaponInfo ?? 'Guns'}</span>
                <ChevronDown className="size-3 shrink-0 opacity-75" />
              </button>

              <button
                type="button"
                onClick={() => openMobileFilters('categories')}
                className={`btn-tactile inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                  categoryFilter !== 'ALL'
                    ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA]'
                }`}
              >
                <Layers className="size-3.5 shrink-0" />
                <span>{categoryFilter === 'ALL' ? 'Category' : categoryFilter}</span>
                <ChevronDown className="size-3 shrink-0 opacity-75" />
              </button>

              <button
                type="button"
                onClick={cycleMobileSort}
                aria-label={`Sort: ${
                  sortBy === 'trending' ? 'Trending' : sortBy === 'top' ? 'Top Rated' : 'Newest'
                }. Tap to switch sort order.`}
                className={`btn-tactile inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                  sortBy !== 'trending'
                    ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA]'
                }`}
              >
                <ArrowUpDown className="size-3.5 shrink-0" />
                <span>
                  {sortBy === 'trending' ? 'Trending' : sortBy === 'top' ? 'Top' : 'New'}
                </span>
              </button>
            </div>

            {/* Desktop Single-Row Editorial Filter Rail */}
            <div className="relative z-20 hidden min-w-0 flex-wrap items-center gap-x-2.5 gap-y-2 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 dark:border-[#27272A] dark:bg-[#111114] md:flex">
              {/* Game Mode Group */}
              <div
                role="group"
                aria-label="Game mode filter"
                className="flex flex-wrap items-center gap-1 border-r border-[#E4E4E7] pr-2.5 dark:border-[#27272A]"
              >
                <button
                  type="button"
                  aria-pressed={modeFilter === 'ALL'}
                  onClick={() => handleModeFilterChange('ALL')}
                  className={`${railBtnBase} ${modeFilter === 'ALL' ? railBtnActive : railBtnIdle}`}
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
                    className={`${railBtnBase} ${modeFilter === mode ? railBtnActive : railBtnIdle}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={GAME_MODE_META[mode].icon}
                      alt=""
                      className="h-4 w-auto shrink-0 object-contain"
                    />
                    <span>{mode}</span>
                  </button>
                ))}
              </div>

              {/* MP Sub-Mode Group */}
              {modeFilter !== 'BR' && (
                <div
                  role="group"
                  aria-label="Filter by Multiplayer sub-mode"
                  className="flex min-w-0 flex-wrap items-center gap-1 border-r border-[#E4E4E7] pr-2.5 dark:border-[#27272A]"
                >
                  <button
                    type="button"
                    aria-pressed={mpSubModeFilter === 'ALL'}
                    onClick={() => handleMpSubModeFilterChange('ALL')}
                    className={`${railBtnBase} ${
                      mpSubModeFilter === 'ALL' ? railBtnActive : railBtnIdle
                    }`}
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
                        className={`${railBtnBase} ${active ? railBtnActive : railBtnIdle}`}
                      >
                        <span
                          className={`inline-flex shrink-0 items-center justify-center rounded px-1 py-0.5 ${
                            active
                              ? 'bg-transparent p-0 dark:bg-[#18181B] dark:px-1 dark:py-0.5'
                              : 'bg-[#18181B] dark:bg-transparent dark:p-0'
                          }`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={sub.icon}
                            alt=""
                            className="h-3 w-auto shrink-0 object-contain"
                          />
                        </span>
                        <span>{sub.shortLabel.replaceAll(' / ', '/')}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Searchable All Guns Combobox + Category Dropdown */}
              <div className="relative flex min-w-0 items-center gap-2">
                <div ref={gunsDropdownRef} className="relative flex min-w-0 items-center gap-1">
                  <button
                    ref={gunsTriggerRef}
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={gunsMenuOpen}
                    aria-controls="all-guns-listbox"
                    onClick={() => {
                      setOpenFilter(gunsMenuOpen ? null : 'guns');
                      setGunSearchQuery('');
                    }}
                    className={`btn-tactile flex min-h-9 min-w-36 items-center justify-between gap-2 rounded-lg border px-3 text-xs font-semibold ${
                      selectedWeaponSlug
                        ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                        : gunsMenuOpen
                          ? 'border-[#09090B] bg-[#FFFFFF] text-[#09090B] dark:border-[#FAFAFA] dark:bg-[#18181B] dark:text-[#FAFAFA]'
                          : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:hover:border-[#52525B]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Crosshair className="size-3.5 shrink-0" />
                      <span className="truncate">
                        {activeWeaponInfo ? activeWeaponInfo : 'All Guns'}
                      </span>
                      {!selectedWeaponSlug && (
                        <span className="font-mono-num shrink-0 rounded border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.2 text-[10px] text-[#52525B] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#A1A1AA]">
                          {categoryGunCount}
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      className={`size-3.5 shrink-0 transition-transform duration-150 ${
                        gunsMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {selectedWeaponSlug && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedWeaponSlug(null);
                        setOpenFilter(null);
                        setGunSearchQuery('');
                        gunsTriggerRef.current?.focus();
                      }}
                      aria-label={`Clear ${activeWeaponInfo ?? 'selected gun'} filter`}
                      className="btn-tactile inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}

                  {gunsMenuOpen && (
                    <div className="absolute top-full left-0 z-40 mt-2 w-80 overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-2 shadow-xl dark:border-[#27272A] dark:bg-[#111114]">
                      <div className="relative mb-2">
                        <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-[#71717A] dark:text-[#A1A1AA]" />
                        <input
                          ref={gunsSearchInputRef}
                          type="search"
                          value={gunSearchQuery}
                          onChange={(e) => setGunSearchQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && filteredGunOptions.length > 0) {
                              e.preventDefault();
                              setSelectedWeaponSlug(filteredGunOptions[0].slug);
                              setOpenFilter(null);
                              setGunSearchQuery('');
                              gunsTriggerRef.current?.focus();
                            }
                          }}
                          placeholder={
                            categoryFilter === 'ALL'
                              ? 'Search all guns (Signal 50, USS 9...)'
                              : `Search ${categoryFilter} guns`
                          }
                          aria-label="Search all guns"
                          className="armory-search min-h-9 w-full rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] py-1.5 pr-8 pl-8 text-sm text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:bg-[#FFFFFF] focus:outline-none dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:placeholder:text-[#A1A1AA] dark:focus:border-[#FAFAFA]"
                        />
                        {gunSearchQuery && (
                          <button
                            type="button"
                            onClick={() => {
                              setGunSearchQuery('');
                              gunsSearchInputRef.current?.focus();
                            }}
                            aria-label="Clear gun search"
                            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
                          >
                            <X className="size-3.5" />
                          </button>
                        )}
                      </div>

                      <div
                        id="all-guns-listbox"
                        role="listbox"
                        aria-label="Filter by weapon"
                        className="mono-scroll max-h-[min(320px,45dvh)] space-y-1 overflow-y-auto pr-0.5"
                      >
                        <button
                          type="button"
                          role="option"
                          aria-selected={selectedWeaponSlug === null}
                          onClick={() => {
                            setSelectedWeaponSlug(null);
                            setOpenFilter(null);
                            setGunSearchQuery('');
                            gunsTriggerRef.current?.focus();
                          }}
                          className={`btn-tactile flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs ${
                            selectedWeaponSlug === null
                              ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                              : 'border-transparent text-[#09090B] hover:bg-[#F4F4F5] dark:text-[#FAFAFA] dark:hover:bg-[#18181B]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2 font-semibold">
                            <Crosshair className="size-3.5 shrink-0" />
                            <span>All Guns ({categoryGunCount})</span>
                          </span>
                          <span
                            className={`font-mono-num flex shrink-0 items-center gap-1.5 text-[10px] ${
                              selectedWeaponSlug === null
                                ? 'text-white/80 dark:text-[#09090B]/75'
                                : 'text-[#52525B] dark:text-[#A1A1AA]'
                            }`}
                          >
                            <span>
                              {categoryBuildCount} {categoryBuildCount === 1 ? 'build' : 'builds'}
                            </span>
                            {selectedWeaponSlug === null && <Check className="size-3.5" />}
                          </span>
                        </button>

                        {filteredGunOptions.length === 0 ? (
                          <div className="px-3 py-6 text-center text-pretty text-xs text-[#52525B] dark:text-[#A1A1AA]">
                            {gunSearchQuery.trim() ? (
                              <>No guns match &ldquo;{gunSearchQuery.trim()}&rdquo;.</>
                            ) : (
                              'No guns in this category.'
                            )}
                          </div>
                        ) : (
                          filteredGunOptions.map((w) => {
                            const isSelected = selectedWeaponSlug === w.slug;
                            const count = buildCountBySlug.get(w.slug) ?? 0;
                            const tierForMode =
                              modeFilter === 'BR'
                                ? w.brTier
                                : modeFilter === 'MP'
                                  ? w.mpTier
                                  : w.mpTier === 'S' || w.brTier === 'S'
                                    ? 'S'
                                    : w.mpTier !== 'OFF'
                                      ? w.mpTier
                                      : w.brTier;

                            return (
                              <button
                                key={w.slug}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                onClick={() => {
                                  setSelectedWeaponSlug(w.slug);
                                  setOpenFilter(null);
                                  setGunSearchQuery('');
                                  gunsTriggerRef.current?.focus();
                                }}
                                className={`btn-tactile flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left ${
                                  isSelected
                                    ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                                    : 'border-transparent text-[#09090B] hover:bg-[#F4F4F5] dark:text-[#FAFAFA] dark:hover:bg-[#18181B]'
                                }`}
                              >
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <span className="truncate text-xs font-semibold">{w.name}</span>
                                  {w.slug === 'signal-50' && (
                                    <span
                                      className={`font-mono-num shrink-0 rounded px-1 py-0.2 text-[9px] font-bold uppercase ${
                                        isSelected
                                          ? 'bg-white text-[#09090B] dark:bg-[#09090B] dark:text-[#FAFAFA]'
                                          : 'bg-[#09090B] text-white dark:bg-[#FAFAFA] dark:text-[#09090B]'
                                      }`}
                                    >
                                      NEW
                                    </span>
                                  )}
                                  <span
                                    className={`font-mono-num shrink-0 rounded border px-1.5 py-0.2 text-[9px] font-medium uppercase ${
                                      isSelected
                                        ? 'border-white/25 bg-white/10 text-white dark:border-black/20 dark:bg-black/10 dark:text-[#09090B]'
                                        : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#52525B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]'
                                    }`}
                                  >
                                    {w.weaponClass}
                                  </span>
                                  {tierForMode === 'S' && (
                                    <span
                                      className={`font-mono-num shrink-0 rounded border px-1 py-0.2 text-[9px] font-bold ${
                                        isSelected
                                          ? 'border-white/40 text-white dark:border-black/30 dark:text-[#09090B]'
                                          : 'border-[#09090B] text-[#09090B] dark:border-[#FAFAFA] dark:text-[#FAFAFA]'
                                      }`}
                                    >
                                      S
                                    </span>
                                  )}
                                </span>

                                <span className="font-mono-num flex shrink-0 items-center gap-1.5 text-[10px]">
                                  <span
                                    className={
                                      isSelected
                                        ? 'font-semibold'
                                        : count > 0
                                          ? 'font-semibold text-[#09090B] dark:text-[#FAFAFA]'
                                          : 'text-[#71717A] dark:text-[#A1A1AA]'
                                    }
                                  >
                                    {count > 0
                                      ? `${count} ${count === 1 ? 'build' : 'builds'}`
                                      : '0'}
                                  </span>
                                  {isSelected && <Check className="size-3.5" />}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Category Dropdown */}
                <div ref={categoryDropdownRef} className="relative flex min-w-0 items-center gap-1">
                  <button
                    ref={categoryTriggerRef}
                    type="button"
                    aria-expanded={categoryMenuOpen}
                    aria-controls={categoryMenuOpen ? 'category-options' : undefined}
                    onClick={() => {
                      setOpenFilter(categoryMenuOpen ? null : 'categories');
                      setGunSearchQuery('');
                    }}
                    className={`btn-tactile flex min-h-9 min-w-36 items-center justify-between gap-2 rounded-lg border px-3 text-xs font-semibold ${
                      categoryFilter !== 'ALL'
                        ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                        : categoryMenuOpen
                          ? 'border-[#09090B] bg-[#FFFFFF] text-[#09090B] dark:border-[#FAFAFA] dark:bg-[#18181B] dark:text-[#FAFAFA]'
                          : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:hover:border-[#52525B]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Layers className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {categoryFilter === 'ALL' ? 'All Categories' : categoryFilter}
                      </span>
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={`size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none ${
                        categoryMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {categoryFilter !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => handleCategoryFilterChange('ALL')}
                      aria-label={`Clear ${categoryFilter} category filter`}
                      className="btn-tactile inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}

                  {categoryMenuOpen && (
                    <div
                      id="category-options"
                      role="group"
                      aria-label="Filter by gun category"
                      className="mono-scroll absolute top-full right-0 z-40 mt-2 max-h-[48dvh] w-64 space-y-0.5 overflow-y-auto rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-2 shadow-xl dark:border-[#27272A] dark:bg-[#111114]"
                    >
                      {(['ALL', ...WEAPON_CLASSES] as const).map((category) => {
                        const selected = categoryFilter === category;
                        const guns = gunCountByCategory.get(category) ?? 0;
                        const builds = buildCountByCategory.get(category) ?? 0;
                        return (
                          <button
                            key={category}
                            ref={selected ? selectedCategoryOptionRef : undefined}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => handleCategoryFilterChange(category)}
                            className={`btn-tactile flex min-h-9 w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs ${
                              selected
                                ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                                : 'border-transparent text-[#09090B] hover:bg-[#F4F4F5] dark:text-[#FAFAFA] dark:hover:bg-[#18181B]'
                            }`}
                          >
                            <span className="min-w-0 flex-1 font-semibold">
                              {category === 'ALL' ? 'All Categories' : category}
                            </span>
                            <span
                              className={`font-mono-num shrink-0 text-[10px] tabular-nums ${
                                selected
                                  ? 'text-white/80 dark:text-[#09090B]/75'
                                  : 'text-[#52525B] dark:text-[#A1A1AA]'
                              }`}
                            >
                              {guns}g · {builds}b
                            </span>
                            <Check
                              className={`size-3.5 shrink-0 ${selected ? '' : 'invisible'}`}
                              aria-hidden="true"
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Sort Segmented Control */}
              <div
                role="group"
                aria-label="Sort loadouts"
                className="inline-flex rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] p-0.5 dark:border-[#27272A] dark:bg-[#18181B] xl:ml-auto"
              >
                {(
                  [
                    { id: 'trending', label: 'Trending', short: 'Trending' },
                    { id: 'top', label: 'Top Rated', short: 'Top' },
                    { id: 'newest', label: 'Newest', short: 'New' },
                  ] as const
                ).map((option) => {
                  const active = sortBy === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-label={option.label}
                      aria-pressed={active}
                      onClick={() => setSortBy(option.id)}
                      className={`btn-tactile inline-flex min-h-8 items-center rounded-md px-2.5 text-xs font-semibold ${
                        active
                          ? 'bg-[#09090B] text-white dark:bg-[#FAFAFA] dark:text-[#09090B]'
                          : 'text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
                      }`}
                    >
                      {option.short}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Section Heading & Active Filter Reset */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 sm:gap-x-3">
                <h1 className="font-display text-2xl leading-tight font-bold tracking-tight text-[#09090B] dark:text-[#FAFAFA] md:text-3xl">
                  Armory
                </h1>
                {!loading && !showStandaloneNetworkError && (
                  <span
                    role="status"
                    className="font-mono-num text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]"
                  >
                    {filteredLoadouts.length} {filteredLoadouts.length === 1 ? 'build' : 'builds'}
                  </span>
                )}
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="btn-tactile inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#09090B] hover:border-[#A1A1AA] hover:bg-[#FAFAFA] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA] dark:hover:border-[#52525B]"
                >
                  <RotateCcw className="size-3.5" />
                  <span>Reset Filters</span>
                </button>
              )}
            </div>

            {/* Grid / Skeletons / Network Error State / Empty State */}
            {loading ? (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <LoadoutCardSkeleton key={idx} />
                ))}
              </div>
            ) : showStandaloneNetworkError ? (
              <div
                role="alert"
                className="flex flex-col items-center justify-center rounded-2xl border border-rose-300 bg-rose-50 px-6 py-14 text-center dark:border-rose-500/40 dark:bg-rose-950/40"
              >
                <div className="flex size-12 items-center justify-center rounded-xl border border-rose-300 bg-[#FFFFFF] text-rose-700 dark:border-rose-500/45 dark:bg-[#111114] dark:text-rose-400">
                  <AlertTriangle className="size-6" />
                </div>
                <h2 className="font-display mt-3.5 text-balance text-lg font-bold tracking-tight text-rose-900 uppercase dark:text-rose-100">
                  Unable to Load Community Builds
                </h2>
                <p className="mt-1 max-w-md text-pretty text-xs leading-relaxed text-rose-800 dark:text-rose-200">
                  {fetchError}
                </p>
                <button
                  type="button"
                  onClick={() => void fetchLoadouts(true)}
                  disabled={refreshing}
                  className="btn-tactile mt-5 inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#09090B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-50 dark:bg-[#FAFAFA] dark:text-[#09090B]"
                >
                  <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  <span>Retry Connection</span>
                </button>
              </div>
            ) : filteredLoadouts.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D4D4D8] bg-[#FAFAFA] px-6 py-14 text-center dark:border-[#3F3F46] dark:bg-[#111114]">
                <div className="flex size-12 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                  <Crosshair className="size-6" />
                </div>
                <h2 className="font-display mt-3.5 text-balance text-lg font-bold tracking-tight text-[#09090B] uppercase dark:text-[#FAFAFA]">
                  No Matching Loadouts Found
                </h2>
                <p className="mt-1 max-w-md text-pretty text-xs leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                  {hasActiveFilters
                    ? 'No community builds match your current search or mode filters.'
                    : 'Upload a Gunsmith screenshot to publish the first build.'}
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#09090B] px-4 text-xs font-semibold text-white hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]"
                    >
                      <RotateCcw className="size-3.5" />
                      <span>Clear Filters</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setUploadOpen(true)}
                      className="btn-tactile inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#09090B] px-4 text-xs font-semibold text-white hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]"
                    >
                      <Plus className="size-3.5 stroke-[2.5]" />
                      <span>Upload Loadout</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-2">
                {filteredLoadouts.map((loadout) => renderCard(loadout))}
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

      {/* Solid Thumb-Reachable Mobile Bottom Dock (< md only) */}
      <div className="safe-bottom-dock pointer-events-none fixed inset-x-4 z-30 md:hidden">
        <div className="pointer-events-auto mx-auto flex max-w-sm items-center gap-2 rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-1.5 shadow-xl dark:border-[#27272A] dark:bg-[#111114]">
          <nav
            aria-label="Mobile views"
            className="flex min-w-0 flex-1 items-center rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-0.5 dark:border-[#27272A] dark:bg-[#18181B]"
          >
            <button
              type="button"
              onClick={() => {
                setOpenFilter(null);
                setActiveTab('loadouts');
              }}
              aria-current={activeTab === 'loadouts' ? 'page' : undefined}
              className={`btn-tactile inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold ${
                activeTab === 'loadouts'
                  ? 'bg-[#09090B] text-white dark:bg-[#FAFAFA] dark:text-[#09090B]'
                  : 'text-[#52525B] dark:text-[#A1A1AA]'
              }`}
            >
              <Crosshair className="size-3.5 shrink-0" />
              <span>Armory</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenFilter(null);
                setMobileFiltersOpen(false);
                setActiveTab('meta');
              }}
              aria-current={activeTab === 'meta' ? 'page' : undefined}
              className={`btn-tactile inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold ${
                activeTab === 'meta'
                  ? 'bg-[#09090B] text-white dark:bg-[#FAFAFA] dark:text-[#09090B]'
                  : 'text-[#52525B] dark:text-[#A1A1AA]'
              }`}
            >
              <Trophy className="size-3.5 shrink-0" />
              <span>Meta</span>
            </button>
          </nav>

          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="btn-tactile inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#09090B] px-4 text-xs font-semibold text-white hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]"
          >
            <Plus className="size-4 stroke-[2.5]" />
            <span>Upload</span>
          </button>
        </div>
      </div>

      {/* Solid Flat Mobile Filter Bottom Sheet (< md only) */}
      {mobileFiltersOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/65 md:hidden"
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
            className="sheet-panel relative flex max-h-[84dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-b-0 border-[#E4E4E7] bg-[#FFFFFF] shadow-2xl focus:outline-none dark:border-[#27272A] dark:bg-[#111114]"
          >
            <div
              aria-hidden="true"
              className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#D4D4D8] dark:bg-[#3F3F46]"
            />

            <div className="flex items-center justify-between gap-3 border-b border-[#E4E4E7] px-4 py-3 dark:border-[#27272A]">
              <div className="flex items-center gap-2">
                <h2
                  id="mobile-filters-title"
                  className="font-display text-lg font-bold tracking-tight text-[#09090B] dark:text-[#FAFAFA]"
                >
                  Filters
                </h2>
                {activeFilterCount > 0 && (
                  <span className="font-mono-num rounded-md bg-[#09090B] px-2 py-0.5 text-[11px] font-semibold text-white dark:bg-[#FAFAFA] dark:text-[#09090B]">
                    {activeFilterCount} active
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                aria-label="Close filters"
                className="btn-tactile inline-flex size-10 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] text-[#52525B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="sheet-scroll flex-1 space-y-5 overflow-y-auto px-4 py-4">
              {/* Sort */}
              <div className="space-y-2">
                <span className="font-mono-num block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#A1A1AA]">
                  Sort By
                </span>
                <div role="group" aria-label="Sort loadouts" className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'trending', label: 'Trending' },
                      { id: 'top', label: 'Top Rated' },
                      { id: 'newest', label: 'Newest' },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={sortBy === option.id}
                      onClick={() => setSortBy(option.id)}
                      className={`btn-tactile flex min-h-11 items-center justify-center rounded-lg border px-3 text-xs font-semibold ${
                        sortBy === option.id
                          ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                          : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Game Mode */}
              <div className="space-y-2">
                <span className="font-mono-num block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#A1A1AA]">
                  Game Mode
                </span>
                <div role="group" aria-label="Filter by game mode" className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    aria-pressed={modeFilter === 'ALL'}
                    onClick={() => handleModeFilterChange('ALL')}
                    className={`btn-tactile flex min-h-11 items-center justify-center rounded-lg border px-3 text-xs font-semibold ${
                      modeFilter === 'ALL'
                        ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                        : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]'
                    }`}
                  >
                    All Modes
                  </button>
                  {(['MP', 'BR'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={modeFilter === mode}
                      onClick={() => handleModeFilterChange(mode)}
                      className={`btn-tactile flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                        modeFilter === mode
                          ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                          : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]'
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={GAME_MODE_META[mode].icon}
                        alt=""
                        className="h-4 w-auto shrink-0 object-contain"
                      />
                      <span>{mode}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* MP Sub-Mode */}
              {modeFilter !== 'BR' && (
                <div className="space-y-2">
                  <span className="font-mono-num block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#A1A1AA]">
                    MP Mode
                  </span>
                  <div
                    role="group"
                    aria-label="Filter by Multiplayer sub-mode"
                    className="grid grid-cols-2 gap-2"
                  >
                    <button
                      type="button"
                      aria-pressed={mpSubModeFilter === 'ALL'}
                      onClick={() => handleMpSubModeFilterChange('ALL')}
                      className={`btn-tactile flex min-h-11 items-center justify-center rounded-lg border px-3 text-xs font-semibold ${
                        mpSubModeFilter === 'ALL'
                          ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                          : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]'
                      }`}
                    >
                      All MP Modes
                    </button>
                    {MP_SUB_MODES.map((sub) => {
                      const active = mpSubModeFilter === sub.value;
                      return (
                        <button
                          key={sub.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleMpSubModeFilterChange(sub.value)}
                          className={`btn-tactile flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold ${
                            active
                              ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                              : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]'
                          }`}
                        >
                          <span
                            className={`inline-flex shrink-0 items-center justify-center rounded px-1 py-0.5 ${
                              active
                                ? 'bg-transparent p-0 dark:bg-[#18181B] dark:px-1 dark:py-0.5'
                                : 'bg-[#18181B] dark:bg-transparent dark:p-0'
                            }`}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={sub.icon}
                              alt=""
                              className="h-3.5 w-auto shrink-0 object-contain"
                            />
                          </span>
                          <span className="truncate">{sub.shortLabel.replaceAll(' / ', '/')}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Searchable All Guns (129) */}
              <div ref={mobileGunsSectionRef} className="scroll-mt-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-num text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#A1A1AA]">
                    All Guns ({categoryGunCount})
                  </span>
                  {selectedWeaponSlug && (
                    <button
                      type="button"
                      onClick={() => setSelectedWeaponSlug(null)}
                      className="text-xs font-semibold text-[#09090B] underline underline-offset-2 dark:text-[#FAFAFA]"
                    >
                      Clear gun
                    </button>
                  )}
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[#71717A] dark:text-[#A1A1AA]" />
                  <input
                    ref={mobileGunSearchInputRef}
                    type="search"
                    enterKeyHint="search"
                    autoCapitalize="none"
                    autoCorrect="off"
                    value={gunSearchQuery}
                    onChange={(e) => setGunSearchQuery(e.target.value)}
                    placeholder={
                      categoryFilter === 'ALL'
                        ? `Search ${weapons.length} guns (Signal 50, USS 9...)`
                        : `Search ${categoryFilter} guns`
                    }
                    aria-label="Search all guns"
                    className="armory-search min-h-11 w-full rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] pr-10 pl-10 text-base text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:bg-[#FFFFFF] focus:outline-none dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:placeholder:text-[#A1A1AA] dark:focus:border-[#FAFAFA]"
                  />
                  {gunSearchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setGunSearchQuery('');
                        mobileGunSearchInputRef.current?.focus();
                      }}
                      aria-label="Clear gun search"
                      className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-[#52525B] dark:text-[#A1A1AA]"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>

                <div
                  role="listbox"
                  aria-label="Choose weapon"
                  className="sheet-scroll max-h-56 space-y-1 overflow-y-auto rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-1.5 dark:border-[#27272A] dark:bg-[#0D0D10]"
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedWeaponSlug === null}
                    onClick={() => setSelectedWeaponSlug(null)}
                    className={`btn-tactile flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border px-3 text-left text-xs ${
                      selectedWeaponSlug === null
                        ? 'border-[#09090B] bg-[#09090B] font-semibold text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                        : 'border-transparent text-[#09090B] dark:text-[#FAFAFA]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2 font-semibold">
                      <Crosshair className="size-3.5 shrink-0" />
                      <span>All Guns ({categoryGunCount})</span>
                    </span>
                    <span
                      className={`font-mono-num flex shrink-0 items-center gap-1.5 text-[11px] ${
                        selectedWeaponSlug === null
                          ? 'text-white/80 dark:text-[#09090B]/75'
                          : 'text-[#52525B] dark:text-[#A1A1AA]'
                      }`}
                    >
                      <span>{categoryBuildCount}</span>
                      {selectedWeaponSlug === null && <Check className="size-4" />}
                    </span>
                  </button>

                  {filteredGunOptions.length === 0 ? (
                    <div className="px-3 py-5 text-center text-xs text-[#52525B] dark:text-[#A1A1AA]">
                      No guns match &ldquo;{gunSearchQuery.trim()}&rdquo;.
                    </div>
                  ) : (
                    filteredGunOptions.map((w) => {
                      const isSelected = selectedWeaponSlug === w.slug;
                      const count = buildCountBySlug.get(w.slug) ?? 0;
                      const tierForMode =
                        modeFilter === 'BR'
                          ? w.brTier
                          : modeFilter === 'MP'
                            ? w.mpTier
                            : w.mpTier === 'S' || w.brTier === 'S'
                              ? 'S'
                              : w.mpTier !== 'OFF'
                                ? w.mpTier
                                : w.brTier;

                      return (
                        <button
                          key={w.slug}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => setSelectedWeaponSlug(w.slug)}
                          className={`btn-tactile flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border px-3 text-left ${
                            isSelected
                              ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                              : 'border-transparent text-[#09090B] dark:text-[#FAFAFA]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-xs font-semibold">{w.name}</span>
                            {w.slug === 'signal-50' && (
                              <span
                                className={`font-mono-num shrink-0 rounded px-1.5 py-0.2 text-[9px] font-bold uppercase ${
                                  isSelected
                                    ? 'bg-white text-[#09090B] dark:bg-[#09090B] dark:text-[#FAFAFA]'
                                    : 'bg-[#09090B] text-white dark:bg-[#FAFAFA] dark:text-[#09090B]'
                                }`}
                              >
                                NEW
                              </span>
                            )}
                            <span
                              className={`font-mono-num shrink-0 rounded border px-1.5 py-0.2 text-[9px] uppercase ${
                                isSelected
                                  ? 'border-white/25 text-white dark:border-black/20 dark:text-[#09090B]'
                                  : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#52525B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]'
                              }`}
                            >
                              {w.weaponClass}
                            </span>
                            {tierForMode !== 'OFF' && (
                              <span
                                className={`font-mono-num shrink-0 rounded border px-1 py-0.2 text-[9px] font-bold ${
                                  isSelected
                                    ? 'border-white/40 text-white dark:border-black/30 dark:text-[#09090B]'
                                    : 'border-[#09090B] text-[#09090B] dark:border-[#FAFAFA] dark:text-[#FAFAFA]'
                                }`}
                              >
                                {tierForMode}
                              </span>
                            )}
                          </span>
                          <span className="font-mono-num flex shrink-0 items-center gap-1.5 text-[11px]">
                            <span
                              className={
                                isSelected
                                  ? 'font-semibold'
                                  : count > 0
                                    ? 'font-semibold text-[#09090B] dark:text-[#FAFAFA]'
                                    : 'text-[#71717A] dark:text-[#A1A1AA]'
                              }
                            >
                              {count}
                            </span>
                            {isSelected && <Check className="size-4" />}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Categories */}
              <div ref={mobileCategorySectionRef} className="scroll-mt-3 space-y-2">
                <span className="font-mono-num block text-[11px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#A1A1AA]">
                  Category
                </span>
                <div
                  role="group"
                  aria-label="Filter by weapon category"
                  className="grid grid-cols-2 gap-2"
                >
                  {(['ALL', ...WEAPON_CLASSES] as const).map((category) => {
                    const selected = categoryFilter === category;
                    const builds = buildCountByCategory.get(category) ?? 0;
                    return (
                      <button
                        key={category}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => handleCategoryFilterChange(category)}
                        className={`btn-tactile flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 text-left text-xs ${
                          selected
                            ? 'border-[#09090B] bg-[#09090B] font-semibold text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                            : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]'
                        }`}
                      >
                        <span className="truncate font-semibold">
                          {category === 'ALL' ? 'All Categories' : category}
                        </span>
                        <span
                          className={`font-mono-num shrink-0 text-[10px] ${
                            selected
                              ? 'text-white/80 dark:text-[#09090B]/75'
                              : 'text-[#52525B] dark:text-[#A1A1AA]'
                          }`}
                        >
                          {builds}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="safe-bottom flex shrink-0 items-center gap-2 border-t border-[#E4E4E7] bg-[#FAFAFA] px-4 pt-3 dark:border-[#27272A] dark:bg-[#0D0D10]">
              {(hasActiveFilters || sortBy !== 'trending') && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="btn-tactile inline-flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]"
                >
                  <RotateCcw className="size-3.5" />
                  <span>Reset</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className="btn-tactile font-display inline-flex min-h-12 flex-1 items-center justify-center rounded-lg bg-[#09090B] px-5 text-sm font-bold text-white hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]"
              >
                Show {filteredLoadouts.length} {filteredLoadouts.length === 1 ? 'Build' : 'Builds'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Solid Flat Editorial Lightbox */}
      {lightboxLoadout && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lightbox-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxLoadout(null);
          }}
        >
          <div
            ref={lightboxRef}
            tabIndex={-1}
            className="sheet-panel relative flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl border border-b-0 border-[#E4E4E7] bg-[#FFFFFF] shadow-2xl focus:outline-none dark:border-[#27272A] dark:bg-[#111114] sm:rounded-2xl sm:border-b"
          >
            <div
              aria-hidden="true"
              className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#D4D4D8] dark:bg-[#3F3F46] sm:hidden"
            />

            <div className="flex items-start justify-between gap-3 border-b border-[#E4E4E7] bg-[#FAFAFA] px-4 py-3.5 dark:border-[#27272A] dark:bg-[#0D0D10] sm:px-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono-num inline-flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-1.5 py-0.5 text-[10px] font-bold text-[#09090B] uppercase dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={GAME_MODE_META[lightboxLoadout.mode].icon}
                      alt=""
                      className="h-3.5 w-auto shrink-0 object-contain"
                    />
                    {lightboxLoadout.mode}
                  </span>
                  {lightboxMpSubMeta && (
                    <span
                      title={lightboxMpSubMeta.label}
                      className="font-mono-num inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-1.5 py-0.5 text-[10px] font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]"
                    >
                      <span className="inline-flex shrink-0 items-center justify-center rounded bg-[#18181B] px-1 py-0.5 dark:bg-transparent dark:p-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={lightboxMpSubMeta.icon}
                          alt=""
                          className="h-3 w-auto shrink-0 object-contain"
                        />
                      </span>
                      {lightboxMpSubMeta.shortLabel}
                    </span>
                  )}
                  <span className="font-mono-num rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-1.5 py-0.5 text-[10px] font-medium text-[#52525B] uppercase dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]">
                    {lightboxLoadout.weaponClass}
                  </span>
                  <span className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    by {lightboxLoadout.creatorName}
                  </span>
                </div>

                <h2
                  id="lightbox-title"
                  className="font-display mt-1.5 truncate text-balance text-base font-bold tracking-tight text-[#09090B] uppercase dark:text-[#FAFAFA] sm:text-lg"
                >
                  {formatCleanHeading(lightboxLoadout.weaponName, lightboxLoadout.title)}
                </h2>

                {(lightboxLoadout.creatorUid ||
                  lightboxLoadout.tiktokHandle ||
                  lightboxLoadout.instagramHandle) && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {lightboxLoadout.creatorUid && (
                      <button
                        type="button"
                        onClick={() => void handleLightboxCopyUid(lightboxLoadout)}
                        className={`btn-tactile font-mono-num inline-flex min-h-8 items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium sm:min-h-0 ${
                          lightboxUidCopied
                            ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                            : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
                        }`}
                      >
                        {lightboxUidCopied ? (
                          <>
                            <Check className="h-2.5 w-2.5 shrink-0" />
                            <span>UID Copied</span>
                          </>
                        ) : (
                          <>
                            <Hash className="h-2.5 w-2.5 shrink-0" />
                            <span>UID {lightboxLoadout.creatorUid}</span>
                            <Copy className="h-2.5 w-2.5 shrink-0 opacity-75" />
                          </>
                        )}
                      </button>
                    )}
                    {lightboxLoadout.tiktokHandle && (
                      <a
                        href={`https://www.tiktok.com/@${encodeURIComponent(lightboxLoadout.tiktokHandle)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-tactile inline-flex min-h-8 items-center gap-1 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-medium text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] sm:min-h-0"
                      >
                        <TikTokGlyph className="h-2.5 w-2.5 shrink-0" />
                        <span>@{lightboxLoadout.tiktokHandle}</span>
                      </a>
                    )}
                    {lightboxLoadout.instagramHandle && (
                      <a
                        href={`https://www.instagram.com/${encodeURIComponent(lightboxLoadout.instagramHandle)}/`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-tactile inline-flex min-h-8 items-center gap-1 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-medium text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] sm:min-h-0"
                      >
                        <InstagramGlyph className="h-2.5 w-2.5 shrink-0" />
                        <span>@{lightboxLoadout.instagramHandle}</span>
                      </a>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setLightboxLoadout(null)}
                aria-label="Close screenshot preview"
                className="btn-tactile inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] sm:size-9"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="sheet-scroll safe-sheet-bottom grid grid-cols-1 gap-4 overflow-y-auto p-4 sm:p-5 lg:grid-cols-[1.4fr_1fr]">
              <div className="flex items-center justify-center overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#09090B] dark:border-[#27272A]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={lightboxLoadout.imageUrl || lightboxLoadout.thumbnailUrl || ''}
                  alt={`${lightboxLoadout.weaponName} full-screen Gunsmith screenshot`}
                  className="max-h-[60dvh] w-full object-contain"
                />
              </div>

              <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-4 dark:border-[#27272A] dark:bg-[#0D0D10]">
                <div>
                  <div className="font-mono-num mb-2.5 text-[10px] font-semibold tracking-[0.14em] text-[#52525B] uppercase dark:text-[#A1A1AA]">
                    Attachments Summary ({lightboxLoadout.attachments.length}/5)
                  </div>
                  {lightboxLoadout.attachments.length > 0 ? (
                    <div className="space-y-1.5">
                      {lightboxLoadout.attachments.slice(0, 5).map((att, idx) => (
                        <div
                          key={`${att.slot}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-2 dark:border-[#27272A] dark:bg-[#18181B]"
                        >
                          <span className="font-mono-num shrink-0 text-[10px] font-semibold text-[#52525B] uppercase dark:text-[#A1A1AA]">
                            {att.slot}
                          </span>
                          <span className="truncate text-right text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                            {att.name}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-3 text-center text-xs text-[#52525B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]">
                      Full attachment build shown in Gunsmith screenshot
                    </div>
                  )}
                </div>

                {lightboxLoadout.gunsmithCode ? (
                  <button
                    type="button"
                    onClick={() => void handleLightboxCopy(lightboxLoadout)}
                    className={`btn-tactile flex min-h-12 w-full items-center justify-between gap-2 rounded-lg border px-4 py-2.5 text-left sm:min-h-11 ${
                      lightboxCopied
                        ? 'border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-[#09090B]'
                        : 'border-[#09090B] bg-[#09090B] text-white hover:bg-[#27272A] dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]'
                    }`}
                  >
                    <span className="font-mono-num truncate text-xs font-bold tracking-wider">
                      {lightboxLoadout.gunsmithCode}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold">
                      {lightboxCopied ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy Code</span>
                        </>
                      )}
                    </span>
                  </button>
                ) : (
                  <div className="font-mono-num rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-2.5 text-center text-xs text-[#52525B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]">
                    No Gunsmith share code attached
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Upload Modal */}
      <UploadLoadoutModal
        open={uploadOpen}
        visionConfigured={visionConfigured}
        onClose={() => setUploadOpen(false)}
        onCreated={handleLoadoutCreated}
      />

      {/* Crisp Solid Toast Notification Stack */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="safe-toast-dock pointer-events-none fixed right-3 left-3 z-50 flex flex-col items-end gap-2 sm:right-5 sm:left-auto sm:w-88"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast-enter pointer-events-auto flex w-full items-start justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg ${
              t.tone === 'success'
                ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                : t.tone === 'error'
                  ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-500/50 dark:bg-rose-950 dark:text-rose-100'
                  : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA]'
            }`}
          >
            {t.tone === 'success' && (
              <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-400 dark:text-emerald-700" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1 break-words leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss notification"
              className="mt-0.5 shrink-0 rounded p-0.5 opacity-75 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
