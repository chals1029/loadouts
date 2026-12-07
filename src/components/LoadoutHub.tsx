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
  formatLoadoutHeading,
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
    <div aria-hidden="true" className="glass-card min-w-0 overflow-hidden rounded-[1.5rem]">
      <div className="aspect-[20/9] animate-pulse bg-white/[0.06]" />
      <div className="space-y-3 p-4 sm:p-5">
        <div className="h-6 w-36 animate-pulse rounded bg-white/10" />
        <div className="grid grid-cols-2 gap-1.5">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="h-6 animate-pulse rounded-md bg-white/[0.06]" />
          ))}
        </div>
        <div className="h-10 animate-pulse rounded-md bg-white/[0.06]" />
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

  // Every vote rewrites the same signed cookie. Keep feed reads and vote writes in order.
  const enqueueFeedRequest = useCallback((request: () => Promise<void>) => {
    const next = feedRequestQueueRef.current.then(request);
    feedRequestQueueRef.current = next.catch(() => {});
    return next;
  }, []);

  const fetchLoadouts = useCallback(
    (isManualRefresh = false, signal?: AbortSignal) => enqueueFeedRequest(async () => {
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
          likedIds = new Set(data.likedIds.filter((id: unknown): id is string => typeof id === 'string'));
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

  // Mobile filter bottom sheet focus trap + Escape close + scroll-to-section + trigger restoration
  useEffect(() => {
    if (!mobileFiltersOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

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
      document.body.style.overflow = prevOverflow;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      const trigger = mobileFiltersTriggerRef.current;
      if (trigger && trigger.isConnected) {
        trigger.focus();
      }
      mobileFiltersTriggerRef.current = null;
    };
  }, [mobileFiltersOpen, mobileFilterSection]);

  // Lightbox focus trap + Escape close + trigger focus restoration
  useEffect(() => {
    if (!lightboxLoadout) return;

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
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      const trigger = lightboxTriggerRef.current;
      if (trigger && trigger.isConnected) {
        trigger.focus();
      }
      lightboxTriggerRef.current = null;
    };
  }, [lightboxLoadout]);

  const weaponBySlug = useMemo(
    () => new Map(weapons.map((w) => [w.slug, w])),
    [weapons]
  );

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
      // Pin newly added Signal 50 at top when unfiltered or equally matched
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

  const sndSubMeta = useMemo(
    () => MP_SUB_MODES.find((m) => m.value === 'snd'),
    []
  );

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

    return list.map((item) => {
      const liked = optimisticLikes.get(item.id);
      return liked === undefined
        ? item
        : { ...item, upvotes: Math.max(0, item.upvotes + (liked ? 1 : -1)) };
    }).sort((a, b) => {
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
          throw new Error(formatServerErrorMessage(
            res,
            data.error,
            res.status === 429 ? 'Rate limit reached for likes.' : 'Could not update like.'
          ));
        }

        const liked: boolean = data.liked;
        const loadout: LoadoutRecord = data.loadout;
        setUpvotedIds((prev) => updateIdMembership(prev, id, liked));
        writeIdSet(UPVOTED_STORAGE_KEY, updateIdMembership(readIdSet(UPVOTED_STORAGE_KEY), id, liked));
        setLoadouts((prev) =>
          prev.map((item) => (item.id === id ? loadout : item))
        );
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

      writeIdSet(REPORTED_STORAGE_KEY, updateIdMembership(readIdSet(REPORTED_STORAGE_KEY), id, true));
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
      const headerHeight = headerRef.current?.getBoundingClientRect().height ?? 136;
      const targetTop = Math.max(
        0,
        anchor.getBoundingClientRect().top + window.scrollY - headerHeight - 24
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
    }
  }

  async function handleLightboxCopyUid(loadout: LoadoutRecord) {
    if (!loadout.creatorUid) return;
    const ok = await copyTextWithFallback(loadout.creatorUid);
    if (ok) {
      setLightboxUidCopied(true);
      pushToast(`Copied ${loadout.creatorName}'s CODM UID`, 'success');
      window.setTimeout(() => setLightboxUidCopied(false), 1800);
    }
  }

  const showStandaloneNetworkError = Boolean(fetchError && loadouts.length === 0 && !loading);
  const spotlight = !loading && !hasActiveFilters && sortBy === 'trending'
    ? filteredLoadouts[0]
    : undefined;

  function renderCard(loadout: LoadoutRecord, isSpotlight = false) {
    const weapon = weaponBySlug.get(loadout.weaponSlug);
    const tier = weapon
      ? (loadout.mode === 'BR' ? weapon.brTier : weapon.mpTier)
      : (loadout.isFeaturedMeta ? 'S' : 'A');
    const metaTier: MetaTier | null = tier === 'OFF' ? null : tier;

    return (
      <div key={loadout.id} className={!isSpotlight && spotlight?.id === loadout.id ? 'md:hidden' : 'min-w-0'}>
        <WarzoneLoadoutCard
          spotlight={isSpotlight}
          loadout={loadout}
          metaTier={metaTier}
          upvoted={optimisticLikes.get(loadout.id) ?? upvotedIds.has(loadout.id)}
          likeDisabled={!likesReady || optimisticLikes.has(loadout.id)}
          reported={reportedIds.has(loadout.id)}
          onUpvote={(id) => void handleUpvote(id)}
          onReport={(id) => void handleReport(id)}
          onCopyCode={(_code, weaponName) => pushToast(`Copied ${weaponName} Gunsmith code`, 'success')}
          onCopyUid={(_uid, creatorName) => pushToast(`Copied ${creatorName}'s CODM UID`, 'success')}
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

  return (
    <div className="min-h-dvh pb-28 md:pb-16">
      <header ref={headerRef} className="safe-top sticky top-0 z-30 mx-auto max-w-[85rem] px-3 pt-2 sm:px-6 md:pt-3">
        <div className="glass-header grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 rounded-[1.35rem] px-3 py-2 md:grid-cols-[auto_minmax(0,1fr)_auto] md:gap-x-4 md:rounded-full md:px-5 md:py-3">
          <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-2 md:gap-5">
            <button
              type="button"
              onClick={() => {
                setActiveTab('loadouts');
                resetAllFilters();
              }}
              className="btn-tactical font-display shrink-0 text-left text-sm font-extrabold tracking-[0.08em]"
            >
              CODM LOADOUTS
            </button>

            <nav aria-label="Primary views" className="glass-recess hidden rounded-full p-0.5 md:flex">
              {(['loadouts', 'meta'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setOpenFilter(null);
                    setActiveTab(tab);
                  }}
                  aria-current={activeTab === tab ? 'page' : undefined}
                  className={`btn-tactical min-h-8 rounded-full px-2.5 text-xs font-semibold sm:px-3 ${activeTab === tab ? 'glass-primary' : 'text-white/65 hover:text-white'}`}
                >
                  {tab === 'loadouts' ? 'Armory' : 'Meta'}
                </button>
              ))}
            </nav>
          </div>

          <button
            type="button"
            onClick={() => openMobileFilters('all')}
            aria-label={activeFilterCount > 0 ? `Open filters, ${activeFilterCount} active` : 'Open filters'}
            aria-expanded={mobileFiltersOpen}
            className={`btn-tactical col-start-2 row-start-1 inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-semibold md:hidden ${
              activeFilterCount > 0
                ? 'border-white/45 bg-white/14 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                : 'glass-pill text-white'
            }`}
          >
            <SlidersHorizontal className="size-3.5 shrink-0" />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="font-mono-num inline-flex size-5 items-center justify-center rounded-full bg-white text-[10px] font-bold text-black">
                {activeFilterCount}
              </span>
            )}
          </button>

          <div className={`relative col-span-2 row-start-2 min-w-0 md:col-span-1 md:col-start-2 md:row-start-1 ${activeTab === 'meta' ? 'hidden md:block' : 'block'}`}>
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/55" />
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
              placeholder={`Search ${weapons.length} guns, codes, skins…`}
              aria-label="Search loadouts"
              className="armory-search glass-input min-h-10 w-full rounded-full pr-10 pl-10 text-base placeholder:text-white/55 md:pr-9 md:text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-white/65 hover:text-white md:size-7"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="btn-tactical glass-primary col-start-3 row-start-1 hidden min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold md:inline-flex"
          >
            <Plus className="size-4" />
            Upload
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[85rem] px-3 pt-2.5 sm:px-6 md:pt-7">
        {/* Inline Retryable Error Banner (when existing loadouts are still displayed) */}
        {fetchError && !showStandaloneNetworkError && (
          <div
            role="alert"
            className="glass-panel mb-4 flex flex-col gap-3 rounded-2xl border-[#F87171]/40 bg-[#F87171]/[0.08] px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5 text-xs text-[#F87171] sm:text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>{fetchError}</span>
            </div>
            <button
              type="button"
              onClick={() => void fetchLoadouts(true)}
              className="btn-tactical inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#F87171]/50 bg-[#F87171]/16 px-3.5 py-1.5 text-xs font-semibold text-[#FAFAFA] hover:bg-[#F87171]/25"
            >
              <RefreshCw className="size-3.5" />
              Retry
            </button>
          </div>
        )}

        {activeTab === 'loadouts' ? (
          <div
            ref={resultsRef}
            id="loadout-results"
            className="space-y-3 md:space-y-5"
          >
            {spotlight && <div className="hidden md:block">{renderCard(spotlight, true)}</div>}

            {/* Slim One-Tap Mobile Quick Filter Chip Strip (< md only) */}
            <div
              role="region"
              aria-label="Quick loadout filters"
              className="no-scrollbar -mx-3 flex h-10 items-center gap-1.5 overflow-x-auto px-3 sm:-mx-6 sm:px-6 md:hidden"
            >
              <button
                type="button"
                aria-pressed={modeFilter === 'ALL' && mpSubModeFilter === 'ALL'}
                onClick={() => handleModeFilterChange('ALL')}
                className={`btn-tactical inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold ${
                  modeFilter === 'ALL' && mpSubModeFilter === 'ALL'
                    ? 'glass-primary font-bold'
                    : 'glass-pill text-white/80'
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
                className={`btn-tactical inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold ${
                  modeFilter === 'MP' && mpSubModeFilter === 'ALL'
                    ? 'glass-primary font-bold'
                    : 'glass-pill text-white/80'
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={GAME_MODE_META.MP.icon} alt="" className="h-3.5 w-auto shrink-0 object-contain" />
                MP
              </button>

              <button
                type="button"
                aria-pressed={modeFilter === 'BR'}
                onClick={() => handleModeFilterChange('BR')}
                className={`btn-tactical inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold ${
                  modeFilter === 'BR'
                    ? 'glass-primary font-bold'
                    : 'glass-pill text-white/80'
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={GAME_MODE_META.BR.icon} alt="" className="h-3.5 w-auto shrink-0 object-contain" />
                BR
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
                  className={`btn-tactical inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold ${
                    mpSubModeFilter === 'snd'
                      ? 'glass-primary font-bold'
                      : 'glass-pill text-white/80'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={sndSubMeta.icon} alt="" className="h-3.5 w-auto shrink-0 object-contain" />
                  S&amp;D
                </button>
              )}

              <button
                type="button"
                onClick={() => openMobileFilters('guns')}
                className={`btn-tactical inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${
                  selectedWeaponSlug
                    ? 'border-white/50 bg-white/16 text-white'
                    : 'glass-pill text-white/80'
                }`}
              >
                <Crosshair className="size-3.5 shrink-0" />
                <span className="max-w-28 truncate">{activeWeaponInfo ?? 'Guns'}</span>
                <ChevronDown className="size-3 shrink-0 opacity-70" />
              </button>

              <button
                type="button"
                onClick={() => openMobileFilters('categories')}
                className={`btn-tactical inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${
                  categoryFilter !== 'ALL'
                    ? 'border-white/50 bg-white/16 text-white'
                    : 'glass-pill text-white/80'
                }`}
              >
                <Layers className="size-3.5 shrink-0" />
                <span>{categoryFilter === 'ALL' ? 'Category' : categoryFilter}</span>
                <ChevronDown className="size-3 shrink-0 opacity-70" />
              </button>

              <button
                type="button"
                onClick={cycleMobileSort}
                aria-label={`Sort: ${sortBy === 'trending' ? 'Trending' : sortBy === 'top' ? 'Top Rated' : 'Newest'}. Tap to switch sort order.`}
                className={`btn-tactical inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold ${
                  sortBy !== 'trending'
                    ? 'border-white/50 bg-white/16 text-white'
                    : 'glass-pill text-white/80'
                }`}
              >
                <ArrowUpDown className="size-3.5 shrink-0" />
                <span>{sortBy === 'trending' ? 'Trending' : sortBy === 'top' ? 'Top' : 'New'}</span>
              </button>
            </div>

            <div className="armory-rail glass-dock relative z-20 hidden min-w-0 flex-wrap items-center gap-x-2 gap-y-2 rounded-[1.25rem] px-2.5 py-2 sm:gap-x-3 sm:px-3 md:flex xl:rounded-full">
              <div role="group" aria-label="Game mode filter" className="rail-group flex flex-wrap items-center gap-0.5">
                <button
                  type="button"
                  aria-pressed={modeFilter === 'ALL'}
                  onClick={() => handleModeFilterChange('ALL')}
                  className="btn-tactical rail-option"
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
                    className="btn-tactical rail-option"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={GAME_MODE_META[mode].icon} alt="" className="h-4 w-auto shrink-0 object-contain" />
                    {mode}
                  </button>
                ))}
              </div>

              {modeFilter !== 'BR' && (
                <div role="group" aria-label="Filter by Multiplayer sub-mode" className="rail-group flex min-w-0 flex-wrap items-center gap-0.5">
                  <button
                    type="button"
                    aria-pressed={mpSubModeFilter === 'ALL'}
                    onClick={() => handleMpSubModeFilterChange('ALL')}
                    className="btn-tactical rail-option"
                  >
                    All MP
                  </button>
                  {MP_SUB_MODES.map((sub) => (
                    <button
                      key={sub.value}
                      type="button"
                      title={sub.label}
                      aria-pressed={mpSubModeFilter === sub.value}
                      onClick={() => handleMpSubModeFilterChange(sub.value)}
                      className="btn-tactical rail-option"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={sub.icon} alt="" className="h-3.5 w-auto shrink-0 object-contain" />
                      {sub.shortLabel.replaceAll(' / ', '/')}
                    </button>
                  ))}
                </div>
              )}

              <div className="relative grid w-full min-w-0 grid-cols-2 gap-2 sm:flex sm:w-auto">
              {/* Searchable All Guns Combobox */}
              <div ref={gunsDropdownRef} className="flex min-w-0 items-center gap-1 sm:relative">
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
                  className={`btn-tactical flex min-h-11 w-full min-w-0 items-center justify-between gap-1.5 rounded-full border px-2.5 text-xs font-semibold sm:min-h-9 sm:w-auto sm:min-w-32 ${
                    selectedWeaponSlug
                      ? 'border-white/45 bg-white/14 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                      : gunsMenuOpen
                        ? 'glass-pill border-white/28 text-[#FAFAFA]'
                        : 'glass-pill text-[#FAFAFA]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Crosshair className="size-3.5 shrink-0" />
                    <span className="truncate">
                      {activeWeaponInfo ? activeWeaponInfo : 'All Guns'}
                    </span>
                    {!selectedWeaponSlug && (
                      <span className="font-mono-num shrink-0 rounded-md bg-white/[0.08] px-1.5 py-0.2 text-[10px] text-[#A3A3AD]">
                        {categoryGunCount}
                      </span>
                    )}
                  </span>
                  <ChevronDown
                    className={`size-3.5 shrink-0 text-[#A3A3AD] transition-transform duration-150 ${
                      gunsMenuOpen ? 'rotate-180 text-[#FAFAFA]' : ''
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
                    className="btn-tactical glass-pill inline-flex h-11 w-8 shrink-0 items-center justify-center rounded-full text-[#A3A3AD] hover:border-white/45 hover:text-[#FAFAFA] sm:size-8"
                  >
                    <X className="size-3.5" />
                  </button>
                )}

                {gunsMenuOpen && (
                  <div className="absolute top-full left-0 z-40 mt-1.5 w-full overflow-hidden rounded-2xl border border-white/18 bg-[#08080b]/96 p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_24px_60px_rgba(0,0,0,0.95)] backdrop-blur-2xl sm:w-80">
                    {/* Search Input inside Popover */}
                    <div className="relative mb-2">
                      <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-[#A3A3AD]" />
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
                        placeholder={categoryFilter === 'ALL' ? 'Search all guns (Signal 50, USS 9...)' : `Search ${categoryFilter} guns`}
                        aria-label="Search all guns"
                        className="armory-search glass-input w-full rounded-xl py-2 pr-8 pl-8 text-base placeholder:text-[#8E8E98] sm:text-sm"
                      />
                      {gunSearchQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setGunSearchQuery('');
                            gunsSearchInputRef.current?.focus();
                          }}
                          aria-label="Clear gun search"
                          className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-[#A3A3AD] hover:text-[#FAFAFA]"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Scrollable Listbox of All Guns */}
                    <div
                      id="all-guns-listbox"
                      role="listbox"
                      aria-label="Filter by weapon"
                      className="max-h-[min(320px,45dvh)] space-y-1 overflow-y-auto pr-0.5"
                    >
                      {/* All Guns Reset Option */}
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
                        className={`btn-tactical flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left text-xs ${
                          selectedWeaponSlug === null
                            ? 'border-white/45 bg-white/14 text-white'
                            : 'border-transparent text-[#FAFAFA] hover:border-white/12 hover:bg-white/[0.06]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2 font-semibold">
                          <Crosshair className="size-3.5 shrink-0" />
                          <span>All Guns ({categoryGunCount})</span>
                        </span>
                        <span className="font-mono-num flex shrink-0 items-center gap-1.5 text-[10px] text-[#A3A3AD]">
                          <span>
                            {categoryBuildCount} {categoryBuildCount === 1 ? 'build' : 'builds'}
                          </span>
                          {selectedWeaponSlug === null && (
                            <Check className="size-3.5 text-white" />
                          )}
                        </span>
                      </button>

                      {filteredGunOptions.length === 0 ? (
                        <div className="px-3 py-6 text-center text-pretty text-xs text-[#A3A3AD]">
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
                              className={`btn-tactical flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left ${
                                isSelected
                                  ? 'border-white/50 bg-white/15 text-[#FAFAFA]'
                                  : 'border-transparent text-[#FAFAFA] hover:border-white/12 hover:bg-white/[0.06]'
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate text-xs font-semibold text-[#FAFAFA]">
                                  {w.name}
                                </span>
                                {w.slug === 'signal-50' && (
                                  <span className="font-mono-num shrink-0 rounded border border-white/50 bg-white/18 px-1 py-0.2 text-[9px] font-bold text-white uppercase">
                                    NEW
                                  </span>
                                )}
                                <span className="font-mono-num shrink-0 rounded border border-white/10 bg-white/[0.045] px-1.5 py-0.2 text-[9px] font-medium text-[#A3A3AD] uppercase">
                                  {w.weaponClass}
                                </span>
                                {tierForMode !== 'OFF' && (
                                  <span
                                    className={`font-mono-num shrink-0 rounded border px-1 py-0.2 text-[9px] font-bold ${
                                      tierForMode === 'S'
                                        ? 'border-white/40 bg-white/14 text-white'
                                        : tierForMode === 'A'
                                          ? 'border-white/25 bg-white/[0.07] text-[#E4E4E7]'
                                          : 'border-white/16 bg-white/[0.06] text-[#FAFAFA]'
                                    }`}
                                  >
                                    {tierForMode}
                                  </span>
                                )}
                              </span>

                              <span className="font-mono-num flex shrink-0 items-center gap-1.5 text-[10px]">
                                <span
                                  className={
                                    count > 0 ? 'font-semibold text-white' : 'text-[#8E8E98]'
                                  }
                                >
                                  {count > 0
                                    ? `${count} ${count === 1 ? 'build' : 'builds'}`
                                    : '0'}
                                </span>
                                {isSelected && <Check className="size-3.5 text-white" />}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div ref={categoryDropdownRef} className="flex min-w-0 items-center gap-1 sm:relative">
                <button
                  ref={categoryTriggerRef}
                  type="button"
                  aria-expanded={categoryMenuOpen}
                  aria-controls={categoryMenuOpen ? 'category-options' : undefined}
                  onClick={() => {
                    setOpenFilter(categoryMenuOpen ? null : 'categories');
                    setGunSearchQuery('');
                  }}
                  className={`btn-tactical flex min-h-11 w-full min-w-0 items-center justify-between gap-1.5 rounded-full border px-2.5 text-xs font-semibold sm:min-h-9 sm:w-auto sm:min-w-33 ${
                    categoryFilter !== 'ALL'
                      ? 'border-white/45 bg-white/14 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                      : 'glass-pill text-[#FAFAFA]'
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
                    className={`size-3.5 shrink-0 text-[#A3A3AD] transition-transform duration-150 motion-reduce:transition-none ${
                      categoryMenuOpen ? 'rotate-180 text-[#FAFAFA]' : ''
                    }`}
                  />
                </button>
                {categoryFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => handleCategoryFilterChange('ALL')}
                    aria-label={`Clear ${categoryFilter} category filter`}
                    className="btn-tactical glass-pill inline-flex h-11 w-8 shrink-0 items-center justify-center rounded-full text-[#A3A3AD] hover:text-[#FAFAFA] sm:size-8"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
                {categoryMenuOpen && (
                  <div
                    id="category-options"
                    role="group"
                    aria-label="Filter by gun category"
                    className="absolute top-full left-0 z-40 mt-1.5 max-h-[48dvh] w-full space-y-0.5 overflow-y-auto rounded-2xl border border-white/18 bg-[#08080b]/96 p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_24px_60px_rgba(0,0,0,0.95)] backdrop-blur-2xl sm:right-0 sm:left-auto sm:w-64"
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
                          className={`btn-tactical flex min-h-11 w-full items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white sm:min-h-8 ${
                            selected
                              ? 'border-white/45 bg-white/14 text-white'
                              : 'border-transparent text-[#FAFAFA] hover:border-white/12 hover:bg-white/[0.06]'
                          }`}
                        >
                          <span className="min-w-0 flex-1 font-semibold">
                            {category === 'ALL' ? 'All Categories' : category}
                          </span>
                          <span className="font-mono-num shrink-0 text-[10px] text-[#A3A3AD] tabular-nums">
                            {guns} {guns === 1 ? 'gun' : 'guns'} · {builds} {builds === 1 ? 'build' : 'builds'}
                          </span>
                          <Check className={`size-3.5 shrink-0 ${selected ? '' : 'invisible'}`} aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              </div>

              <div role="group" aria-label="Sort loadouts" className="glass-recess inline-flex flex-wrap rounded-full p-0.5 xl:ml-auto">
                {([
                  { id: 'trending', label: 'Trending', short: 'Trending' },
                  { id: 'top', label: 'Top Rated', short: 'Top' },
                  { id: 'newest', label: 'Newest', short: 'New' },
                ] as const).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    aria-label={option.label}
                    aria-pressed={sortBy === option.id}
                    onClick={() => setSortBy(option.id)}
                    className="btn-tactical rail-option"
                  >
                    {option.short}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 sm:gap-x-3">
                <h1 className="font-display text-xl leading-tight font-bold tracking-tight md:text-2xl">Armory</h1>
                {!loading && !showStandaloneNetworkError && (
                  <span role="status" className="font-mono-num text-xs text-white/55">
                    {filteredLoadouts.length} {filteredLoadouts.length === 1 ? 'build' : 'builds'}
                  </span>
                )}
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="btn-tactical glass-pill inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
                >
                  <RotateCcw className="size-3.5" />
                  Reset Filters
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
                className="glass-panel flex flex-col items-center justify-center rounded-2xl border-[#F87171]/35 bg-[#F87171]/[0.06] px-6 py-14 text-center"
              >
                <div className="flex size-12 items-center justify-center rounded-2xl border border-[#F87171]/40 bg-[#F87171]/14 text-[#F87171]">
                  <AlertTriangle className="size-6" />
                </div>
                <h2 className="font-display mt-3.5 text-balance text-lg font-bold tracking-tight text-[#FAFAFA] uppercase">
                  Unable to Load Community Builds
                </h2>
                <p className="mt-1 max-w-md text-pretty text-xs leading-relaxed text-[#A3A3AD]">
                  {fetchError}
                </p>
                <button
                  type="button"
                  onClick={() => void fetchLoadouts(true)}
                  disabled={refreshing}
                  className="btn-tactical mt-5 inline-flex items-center gap-1.5 rounded-xl border border-[#F87171]/50 bg-[#F87171]/18 px-4 py-2 text-xs font-semibold text-[#FAFAFA] hover:bg-[#F87171]/28 disabled:opacity-50"
                >
                  <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  Retry Connection
                </button>
              </div>
            ) : filteredLoadouts.length === 0 ? (
              <div className="glass-panel flex flex-col items-center justify-center rounded-2xl border-dashed border-white/18 px-6 py-14 text-center">
                <div className="flex size-12 items-center justify-center rounded-2xl border border-white/35 bg-white/12 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]">
                  <Crosshair className="size-6" />
                </div>
                <h2 className="font-display mt-3.5 text-balance text-lg font-bold tracking-tight text-[#FAFAFA] uppercase">
                  No Matching Loadouts Found
                </h2>
                <p className="mt-1 max-w-md text-pretty text-xs leading-relaxed text-[#A3A3AD]">
                  {hasActiveFilters
                    ? 'No community builds match your current search or mode filters.'
                    : 'Upload a Gunsmith screenshot to publish the first build.'}
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={resetAllFilters}
                      className="btn-tactical font-display inline-flex items-center gap-1.5 rounded-xl glass-primary px-4 py-2 text-xs font-bold tracking-wider uppercase"
                    >
                      <RotateCcw className="size-3.5" />
                      Clear Filters
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setUploadOpen(true)}
                      className="btn-tactical font-display inline-flex items-center gap-1.5 rounded-xl glass-primary px-4 py-2 text-xs font-bold tracking-wider uppercase"
                    >
                      <Plus className="size-3.5 stroke-[2.5]" />
                      Upload Loadout
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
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

      {/* Thumb-Friendly Floating Liquid Glass Bottom Dock (< md only) */}
      <div className="safe-bottom-dock pointer-events-none fixed inset-x-4 z-30 md:hidden">
        <div className="glass-bottom-dock pointer-events-auto mx-auto flex max-w-sm items-center gap-2 rounded-full p-1.5">
          <nav aria-label="Mobile views" className="glass-recess flex min-w-0 flex-1 items-center rounded-full p-0.5">
            <button
              type="button"
              onClick={() => {
                setOpenFilter(null);
                setActiveTab('loadouts');
              }}
              aria-current={activeTab === 'loadouts' ? 'page' : undefined}
              className={`btn-tactical inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold ${
                activeTab === 'loadouts' ? 'glass-primary font-bold' : 'text-white/70'
              }`}
            >
              <Crosshair className="size-3.5 shrink-0" />
              Armory
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenFilter(null);
                setMobileFiltersOpen(false);
                setActiveTab('meta');
              }}
              aria-current={activeTab === 'meta' ? 'page' : undefined}
              className={`btn-tactical inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold ${
                activeTab === 'meta' ? 'glass-primary font-bold' : 'text-white/70'
              }`}
            >
              <Trophy className="size-3.5 shrink-0" />
              Meta
            </button>
          </nav>

          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="btn-tactical glass-primary inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-bold"
          >
            <Plus className="size-4 stroke-[2.5]" />
            Upload
          </button>
        </div>
      </div>

      {/* Native Liquid Glass Mobile Filter Bottom Sheet (< md only) */}
      {mobileFiltersOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/78 backdrop-blur-md md:hidden"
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
            className="sheet-panel glass-modal relative flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-3xl border-b-0 focus:outline-none"
          >
            <div aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-white/25" />

            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <div className="flex items-center gap-2">
                <h2 id="mobile-filters-title" className="font-display text-lg font-bold tracking-tight">
                  Filters
                </h2>
                {activeFilterCount > 0 && (
                  <span className="font-mono-num rounded-full bg-white/14 px-2 py-0.5 text-[11px] font-semibold text-white">
                    {activeFilterCount} active
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                aria-label="Close filters"
                className="btn-tactical glass-pill inline-flex size-10 items-center justify-center rounded-full text-white/75"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="sheet-scroll flex-1 space-y-5 overflow-y-auto px-4 py-4">
              {/* Sort */}
              <div className="space-y-2">
                <span className="font-mono-num block text-[11px] font-semibold tracking-wider text-white/60 uppercase">
                  Sort By
                </span>
                <div role="group" aria-label="Sort loadouts" className="grid grid-cols-3 gap-2">
                  {([
                    { id: 'trending', label: 'Trending' },
                    { id: 'top', label: 'Top Rated' },
                    { id: 'newest', label: 'Newest' },
                  ] as const).map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={sortBy === option.id}
                      onClick={() => setSortBy(option.id)}
                      className={`btn-tactical flex min-h-11 items-center justify-center rounded-2xl border px-3 text-xs font-semibold ${
                        sortBy === option.id
                          ? 'border-white bg-white text-black font-bold'
                          : 'glass-pill text-white/80'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Game Mode */}
              <div className="space-y-2">
                <span className="font-mono-num block text-[11px] font-semibold tracking-wider text-white/60 uppercase">
                  Game Mode
                </span>
                <div role="group" aria-label="Filter by game mode" className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    aria-pressed={modeFilter === 'ALL'}
                    onClick={() => handleModeFilterChange('ALL')}
                    className={`btn-tactical flex min-h-11 items-center justify-center rounded-2xl border px-3 text-xs font-semibold ${
                      modeFilter === 'ALL'
                        ? 'border-white bg-white text-black font-bold'
                        : 'glass-pill text-white/80'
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
                      className={`btn-tactical flex min-h-11 items-center justify-center gap-1.5 rounded-2xl border px-3 text-xs font-semibold ${
                        modeFilter === mode
                          ? 'border-white bg-white text-black font-bold'
                          : 'glass-pill text-white/80'
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={GAME_MODE_META[mode].icon} alt="" className="h-4 w-auto shrink-0 object-contain" />
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {/* MP Sub-Mode */}
              {modeFilter !== 'BR' && (
                <div className="space-y-2">
                  <span className="font-mono-num block text-[11px] font-semibold tracking-wider text-white/60 uppercase">
                    MP Mode
                  </span>
                  <div role="group" aria-label="Filter by Multiplayer sub-mode" className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      aria-pressed={mpSubModeFilter === 'ALL'}
                      onClick={() => handleMpSubModeFilterChange('ALL')}
                      className={`btn-tactical flex min-h-11 items-center justify-center rounded-2xl border px-3 text-xs font-semibold ${
                        mpSubModeFilter === 'ALL'
                          ? 'border-white bg-white text-black font-bold'
                          : 'glass-pill text-white/80'
                      }`}
                    >
                      All MP Modes
                    </button>
                    {MP_SUB_MODES.map((sub) => (
                      <button
                        key={sub.value}
                        type="button"
                        aria-pressed={mpSubModeFilter === sub.value}
                        onClick={() => handleMpSubModeFilterChange(sub.value)}
                        className={`btn-tactical flex min-h-11 items-center justify-center gap-2 rounded-2xl border px-3 text-xs font-semibold ${
                          mpSubModeFilter === sub.value
                            ? 'border-white bg-white text-black font-bold'
                            : 'glass-pill text-white/80'
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={sub.icon} alt="" className="h-3.5 w-auto shrink-0 object-contain" />
                        <span className="truncate">{sub.shortLabel.replaceAll(' / ', '/')}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Searchable All Guns (129) */}
              <div ref={mobileGunsSectionRef} className="space-y-2 scroll-mt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-num text-[11px] font-semibold tracking-wider text-white/60 uppercase">
                    All Guns ({categoryGunCount})
                  </span>
                  {selectedWeaponSlug && (
                    <button
                      type="button"
                      onClick={() => setSelectedWeaponSlug(null)}
                      className="text-xs font-semibold text-white/70 underline underline-offset-2"
                    >
                      Clear gun
                    </button>
                  )}
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-[#A3A3AD]" />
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
                    className="armory-search glass-input min-h-11 w-full rounded-2xl pr-10 pl-10 text-base placeholder:text-[#8E8E98]"
                  />
                  {gunSearchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setGunSearchQuery('');
                        mobileGunSearchInputRef.current?.focus();
                      }}
                      aria-label="Clear gun search"
                      className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-[#A3A3AD]"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>

                <div
                  role="listbox"
                  aria-label="Choose weapon"
                  className="glass-recess sheet-scroll max-h-56 space-y-1 overflow-y-auto rounded-2xl p-1.5"
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedWeaponSlug === null}
                    onClick={() => setSelectedWeaponSlug(null)}
                    className={`btn-tactical flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-xs ${
                      selectedWeaponSlug === null
                        ? 'border-white/45 bg-white/14 font-bold text-white'
                        : 'border-transparent text-white/85'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2 font-semibold">
                      <Crosshair className="size-3.5 shrink-0" />
                      <span>All Guns ({categoryGunCount})</span>
                    </span>
                    <span className="font-mono-num flex shrink-0 items-center gap-1.5 text-[11px] text-[#A3A3AD]">
                      <span>{categoryBuildCount}</span>
                      {selectedWeaponSlug === null && <Check className="size-4 text-white" />}
                    </span>
                  </button>

                  {filteredGunOptions.length === 0 ? (
                    <div className="px-3 py-5 text-center text-xs text-[#A3A3AD]">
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
                          className={`btn-tactical flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left ${
                            isSelected
                              ? 'border-white/50 bg-white/15 text-white'
                              : 'border-transparent text-[#FAFAFA]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-xs font-semibold">{w.name}</span>
                            {w.slug === 'signal-50' && (
                              <span className="font-mono-num shrink-0 rounded bg-white px-1.5 py-0.2 text-[9px] font-bold text-black uppercase">
                                NEW
                              </span>
                            )}
                            <span className="font-mono-num shrink-0 rounded border border-white/10 bg-white/[0.05] px-1.5 py-0.2 text-[9px] text-[#A3A3AD] uppercase">
                              {w.weaponClass}
                            </span>
                            {tierForMode !== 'OFF' && (
                              <span className="font-mono-num shrink-0 rounded border border-white/25 bg-white/[0.08] px-1 py-0.2 text-[9px] font-bold text-white">
                                {tierForMode}
                              </span>
                            )}
                          </span>
                          <span className="font-mono-num flex shrink-0 items-center gap-1.5 text-[11px]">
                            <span className={count > 0 ? 'font-semibold text-white' : 'text-[#8E8E98]'}>
                              {count}
                            </span>
                            {isSelected && <Check className="size-4 text-white" />}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Categories */}
              <div ref={mobileCategorySectionRef} className="space-y-2 scroll-mt-3">
                <span className="font-mono-num block text-[11px] font-semibold tracking-wider text-white/60 uppercase">
                  Category
                </span>
                <div role="group" aria-label="Filter by weapon category" className="grid grid-cols-2 gap-2">
                  {(['ALL', ...WEAPON_CLASSES] as const).map((category) => {
                    const selected = categoryFilter === category;
                    const builds = buildCountByCategory.get(category) ?? 0;
                    return (
                      <button
                        key={category}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => handleCategoryFilterChange(category)}
                        className={`btn-tactical flex min-h-11 items-center justify-between gap-2 rounded-2xl border px-3 text-left text-xs ${
                          selected
                            ? 'border-white bg-white font-bold text-black'
                            : 'glass-pill text-white/85'
                        }`}
                      >
                        <span className="truncate font-semibold">
                          {category === 'ALL' ? 'All Categories' : category}
                        </span>
                        <span
                          className={`font-mono-num shrink-0 text-[10px] ${
                            selected ? 'text-black/70' : 'text-white/55'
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

            <div className="safe-sheet-bottom flex shrink-0 items-center gap-2 border-t border-white/10 bg-black/75 px-4 pt-3 backdrop-blur-xl">
              {(hasActiveFilters || sortBy !== 'trending') && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="btn-tactical glass-pill inline-flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold text-white"
                >
                  <RotateCcw className="size-3.5" />
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className="btn-tactical glass-primary font-display inline-flex min-h-12 flex-1 items-center justify-center rounded-full px-5 text-sm font-bold tracking-wide"
              >
                Show {filteredLoadouts.length} {filteredLoadouts.length === 1 ? 'Build' : 'Builds'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Frosted Liquid Glass Lightbox */}
      {lightboxLoadout && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/84 backdrop-blur-xl sm:items-center sm:p-6"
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
            className="sheet-panel glass-modal relative flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl border-b-0 focus:outline-none sm:rounded-2xl sm:border-b"
          >
            <div aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-white/25 sm:hidden" />
            <div className="hidden h-[2px] w-full bg-gradient-to-r from-white via-white/35 to-transparent sm:block" />

            <div className="flex items-center justify-between gap-3 border-b border-white/[0.1] bg-black/50 px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="font-display inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase border-white/18 bg-black/45 text-white"
                  >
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
                      className="font-mono-num inline-flex items-center gap-1.5 rounded-md border border-white/16 bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold text-[#FAFAFA]"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={lightboxMpSubMeta.icon}
                        alt=""
                        className="h-3 w-auto shrink-0 object-contain"
                      />
                      {lightboxMpSubMeta.shortLabel}
                    </span>
                  )}
                  <span className="font-mono-num rounded-md border border-white/12 bg-white/[0.045] px-1.5 py-0.5 text-[10px] text-[#FAFAFA] uppercase">
                    {lightboxLoadout.weaponClass}
                  </span>
                  <span className="text-xs text-[#A3A3AD]">by {lightboxLoadout.creatorName}</span>
                </div>
                <h2
                  id="lightbox-title"
                  className="font-display mt-1 truncate text-balance text-base font-bold tracking-tight text-[#FAFAFA] uppercase sm:text-lg"
                >
                  {formatLoadoutHeading(lightboxLoadout.weaponName, lightboxLoadout.title)}
                </h2>
                {(lightboxLoadout.creatorUid ||
                  lightboxLoadout.tiktokHandle ||
                  lightboxLoadout.instagramHandle) && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {lightboxLoadout.creatorUid && (
                      <button
                        type="button"
                        onClick={() => void handleLightboxCopyUid(lightboxLoadout)}
                        className={`btn-tactical font-mono-num inline-flex min-h-8 items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-medium sm:min-h-0 ${
                          lightboxUidCopied
                            ? 'border-white/45 bg-white/14 text-white'
                            : 'glass-pill text-[#A3A3AD] hover:border-white/45 hover:text-[#FAFAFA]'
                        }`}
                      >
                        {lightboxUidCopied ? (
                          <>
                            <Check className="h-2.5 w-2.5 shrink-0" />
                            UID Copied
                          </>
                        ) : (
                          <>
                            <Hash className="h-2.5 w-2.5 shrink-0 text-[#8E8E98]" />
                            UID {lightboxLoadout.creatorUid}
                            <Copy className="h-2.5 w-2.5 shrink-0 opacity-70" />
                          </>
                        )}
                      </button>
                    )}
                    {lightboxLoadout.tiktokHandle && (
                      <a
                        href={`https://www.tiktok.com/@${encodeURIComponent(lightboxLoadout.tiktokHandle)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-tactical glass-pill inline-flex min-h-8 items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium text-[#FAFAFA] hover:border-white/30 sm:min-h-0"
                      >
                        <TikTokGlyph className="h-2.5 w-2.5 shrink-0" />
                        @{lightboxLoadout.tiktokHandle}
                      </a>
                    )}
                    {lightboxLoadout.instagramHandle && (
                      <a
                        href={`https://www.instagram.com/${encodeURIComponent(lightboxLoadout.instagramHandle)}/`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-tactical glass-pill inline-flex min-h-8 items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-medium text-[#FAFAFA] hover:border-white/30 sm:min-h-0"
                      >
                        <InstagramGlyph className="h-2.5 w-2.5 shrink-0" />
                        @{lightboxLoadout.instagramHandle}
                      </a>
                    )}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightboxLoadout(null)}
                aria-label="Close screenshot preview"
                className="btn-tactical glass-pill inline-flex size-10 shrink-0 items-center justify-center rounded-full text-[#A3A3AD] hover:text-[#FAFAFA] sm:size-9 sm:rounded-xl"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="sheet-scroll safe-sheet-bottom grid grid-cols-1 gap-4 overflow-y-auto p-4 sm:p-5 lg:grid-cols-[1.4fr_1fr]">
              <div className="glass-recess flex items-center justify-center overflow-hidden rounded-xl bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={lightboxLoadout.imageUrl || lightboxLoadout.thumbnailUrl || ''}
                  alt={`${lightboxLoadout.weaponName} full-screen Gunsmith screenshot`}
                  className="max-h-[60dvh] w-full object-contain"
                />
              </div>

              <div className="glass-recess flex flex-col justify-between gap-4 rounded-xl p-4">
                <div>
                  <div className="font-mono-num mb-2.5 text-[10px] font-semibold tracking-[0.16em] text-white uppercase">
                    Attachments Summary ({lightboxLoadout.attachments.length}/5)
                  </div>
                  {lightboxLoadout.attachments.length > 0 ? (
                    <div className="space-y-1.5">
                      {lightboxLoadout.attachments.slice(0, 5).map((att, idx) => (
                        <div
                          key={`${att.slot}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 py-2"
                        >
                          <span className="font-mono-num shrink-0 text-[10px] font-semibold text-[#A3A3AD] uppercase">
                            {att.slot}
                          </span>
                          <span className="truncate text-right text-xs font-semibold text-[#FAFAFA]">
                            {att.name}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-3 text-center text-xs text-[#A3A3AD]">
                      Full attachment build shown in Gunsmith screenshot
                    </div>
                  )}
                </div>

                {lightboxLoadout.gunsmithCode ? (
                  <button
                    type="button"
                    onClick={() => void handleLightboxCopy(lightboxLoadout)}
                    className={`btn-tactical flex min-h-12 w-full items-center justify-between gap-2 rounded-full border px-4 py-2.5 text-left sm:min-h-10 sm:rounded-xl sm:px-3.5 ${
                      lightboxCopied
                        ? 'border-white glass-primary'
                        : 'border-white/45 bg-white/14 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] hover:bg-white/22'
                    }`}
                  >
                    <span className="font-mono-num truncate text-xs font-bold tracking-wider">
                      {lightboxLoadout.gunsmithCode}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold">
                      {lightboxCopied ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy Code
                        </>
                      )}
                    </span>
                  </button>
                ) : (
                  <div className="font-mono-num rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-center text-xs text-[#A3A3AD]">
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

      {/* Frosted Liquid Glass Toast Notification Stack */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="safe-toast-dock pointer-events-none fixed right-3 left-3 z-50 flex flex-col items-end gap-2 sm:right-5 sm:left-auto sm:w-88"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast-enter glass-toast pointer-events-auto flex w-full items-start justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              t.tone === 'success'
                ? 'border-white/35 text-white'
                : t.tone === 'error'
                  ? 'border-[#F87171]/45 text-[#F87171]'
                  : 'border-white/20 text-[#FAFAFA]'
            }`}
          >
            {t.tone === 'success' && (
              <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1 break-words leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss notification"
              className="mt-0.5 shrink-0 rounded p-0.5 text-current/70 hover:text-current"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
