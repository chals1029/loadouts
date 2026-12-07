'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crosshair,
  Database,
  Eye,
  EyeOff,
  Flag,
  Flame,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  ScanLine,
  Search,
  ShieldBan,
  ShieldCheck,
  Star,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { copyTextWithFallback } from '@/components/WarzoneLoadoutCard';
import {
  formatLoadoutSubtitle,
  GAME_MODE_META,
  META_TIER_SETTINGS,
  MP_SUB_MODES,
  type DeviceBanRecord,
  type EffectiveWeaponItem,
  type LoadoutRecord,
  type MetaTierSetting,
} from '@/lib/types';

type AdminTab = 'loadouts' | 'meta' | 'bans';
type AdminFilter = 'all' | 'reported' | 'featured';

const ADMIN_SESSION_KEY = 'codm_admin_secret_v1';

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

function formatTimeRemaining(expiresAt: string): string {
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Expiring soon';
  const totalMins = Math.ceil(diffMs / 60000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${mins}m left`;
}

function maskHash(hash: string | null): string | null {
  if (!hash) return null;
  const trimmed = hash.trim();
  if (trimmed.length <= 12) return trimmed;
  return `${trimmed.slice(0, 12)}…`;
}

function normalizeSearch(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function tierButtonClass(tier: MetaTierSetting, active: boolean): string {
  if (!active) {
    return 'border-transparent text-[#A3A3AD] hover:text-[#FAFAFA]';
  }
  if (tier === 'S') {
    return 'border-white/45 bg-white/14 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]';
  }
  if (tier === 'A') {
    return 'border-white/25 bg-white/[0.07] text-[#E4E4E7]';
  }
  if (tier === 'B') {
    return 'border-white/16 bg-black/40 text-[#E4E4E7]';
  }
  return 'border-[#F87171]/45 bg-[#F87171]/16 text-[#FCA5A5] shadow-[inset_0_1px_0_rgba(248,113,113,0.22)]';
}

export default function AdminModerationPage() {
  const [adminKeyInput, setAdminKeyInput] = useState<string>('');
  const [showKey, setShowKey] = useState<boolean>(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [usingDevFallbackKey, setUsingDevFallbackKey] = useState<boolean>(false);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local' | null>(null);
  const [visionConfigured, setVisionConfigured] = useState<boolean | null>(null);

  const [activeTab, setActiveTab] = useState<AdminTab>('loadouts');
  const [loadouts, setLoadouts] = useState<LoadoutRecord[]>([]);
  const [weapons, setWeapons] = useState<EffectiveWeaponItem[]>([]);
  const [bans, setBans] = useState<DeviceBanRecord[]>([]);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  const [unlocking, setUnlocking] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Loadouts tab state
  const [filter, setFilter] = useState<AdminFilter>('all');
  const [search, setSearch] = useState<string>('');
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Meta Picker tab state
  const [metaSearch, setMetaSearch] = useState<string>('');
  const [overriddenOnly, setOverriddenOnly] = useState<boolean>(false);
  const [busySlugs, setBusySlugs] = useState<Set<string>>(() => new Set());
  const [savedSlugs, setSavedSlugs] = useState<Set<string>>(() => new Set());
  const [confirmResetAllMeta, setConfirmResetAllMeta] = useState<boolean>(false);
  const [resettingAllMeta, setResettingAllMeta] = useState<boolean>(false);

  // Bans tab state
  const [busyBanIds, setBusyBanIds] = useState<Set<string>>(() => new Set());
  const [confirmUnbanId, setConfirmUnbanId] = useState<string | null>(null);

  const fetchAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef<number>(0);

  const syncWeaponsState = useCallback((nextWeapons: EffectiveWeaponItem[]) => {
    setWeapons(nextWeapons);
    setNoteDrafts((prev) => {
      const next: Record<string, string> = {};
      for (const w of nextWeapons) {
        next[w.slug] = prev[w.slug] !== undefined ? prev[w.slug] : w.metaNote;
      }
      return next;
    });
  }, []);

  const abortInFlightFetches = useCallback(() => {
    requestSeqRef.current += 1;
    if (fetchAbortRef.current) {
      fetchAbortRef.current.abort();
      fetchAbortRef.current = null;
    }
  }, []);

  const fetchAdminData = useCallback(
    async (key: string, silent = false) => {
      abortInFlightFetches();
      const seq = requestSeqRef.current;
      const controller = new AbortController();
      fetchAbortRef.current = controller;

      if (silent) {
        setRefreshing(true);
      } else {
        setUnlocking(true);
      }
      setAuthError(null);
      setActionError(null);

      try {
        const headers = { 'x-admin-key': key };
        const [loadoutsRes, metaRes, bansRes] = await Promise.all([
          fetch('/api/admin/loadouts', { headers, cache: 'no-store', signal: controller.signal }),
          fetch('/api/admin/meta', { headers, cache: 'no-store', signal: controller.signal }),
          fetch('/api/admin/bans', { headers, cache: 'no-store', signal: controller.signal }),
        ]);

        const [loadoutsData, metaData, bansData] = await Promise.all([
          loadoutsRes.json().catch(() => ({})),
          metaRes.json().catch(() => ({})),
          bansRes.json().catch(() => ({})),
        ]);

        if (controller.signal.aborted || seq !== requestSeqRef.current) {
          return false;
        }

        if (loadoutsRes.status === 401 || metaRes.status === 401 || bansRes.status === 401) {
          if (typeof window !== 'undefined') {
            window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
          }
          setActiveKey(null);
          setAuthError(
            loadoutsData.error || metaData.error || bansData.error || 'Unauthorized admin key.'
          );
          return false;
        }

        if (!loadoutsRes.ok) {
          throw new Error(loadoutsData.error || 'Failed to load moderation queue.');
        }

        setActiveKey(key);
        setLoadouts(Array.isArray(loadoutsData.loadouts) ? loadoutsData.loadouts : []);
        setUsingDevFallbackKey(Boolean(loadoutsData.usingDevFallbackKey));
        setStorageMode(
          loadoutsData.storageMode === 'supabase' || loadoutsData.storageMode === 'local'
            ? loadoutsData.storageMode
            : null
        );
        setVisionConfigured(
          typeof loadoutsData.visionConfigured === 'boolean'
            ? loadoutsData.visionConfigured
            : null
        );

        if (metaRes.ok && Array.isArray(metaData.weapons)) {
          const nextWeapons = metaData.weapons as EffectiveWeaponItem[];
          setWeapons(nextWeapons);
          const freshNotes: Record<string, string> = {};
          for (const w of nextWeapons) {
            freshNotes[w.slug] = w.metaNote;
          }
          setNoteDrafts(freshNotes);
        }

        if (bansRes.ok && Array.isArray(bansData.bans)) {
          setBans(bansData.bans as DeviceBanRecord[]);
        }

        if (typeof window !== 'undefined') {
          window.sessionStorage.setItem(ADMIN_SESSION_KEY, key);
        }
        return true;
      } catch (err) {
        if (controller.signal.aborted || seq !== requestSeqRef.current) {
          return false;
        }
        if (err instanceof DOMException && err.name === 'AbortError') {
          return false;
        }
        const msg = err instanceof Error ? err.message : 'Network error.';
        if (silent) {
          setActionError(msg);
        } else {
          setAuthError(msg);
        }
        return false;
      } finally {
        if (seq === requestSeqRef.current) {
          fetchAbortRef.current = null;
          setUnlocking(false);
          setRefreshing(false);
        }
      }
    },
    [abortInFlightFetches]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = window.sessionStorage.getItem(ADMIN_SESSION_KEY);
    if (!saved) {
      return () => {
        abortInFlightFetches();
      };
    }

    abortInFlightFetches();
    const seq = requestSeqRef.current;
    const controller = new AbortController();
    fetchAbortRef.current = controller;

    (async () => {
      try {
        const headers = { 'x-admin-key': saved };
        const [loadoutsRes, metaRes, bansRes] = await Promise.all([
          fetch('/api/admin/loadouts', { headers, cache: 'no-store', signal: controller.signal }),
          fetch('/api/admin/meta', { headers, cache: 'no-store', signal: controller.signal }),
          fetch('/api/admin/bans', { headers, cache: 'no-store', signal: controller.signal }),
        ]);

        const [loadoutsData, metaData, bansData] = await Promise.all([
          loadoutsRes.json().catch(() => ({})),
          metaRes.json().catch(() => ({})),
          bansRes.json().catch(() => ({})),
        ]);

        if (controller.signal.aborted || seq !== requestSeqRef.current) return;

        if (loadoutsRes.status === 401 || metaRes.status === 401 || bansRes.status === 401) {
          window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
          setAuthError(
            loadoutsData.error || metaData.error || bansData.error || 'Unauthorized admin key.'
          );
          return;
        }
        if (!loadoutsRes.ok) {
          throw new Error(loadoutsData.error || 'Failed to load moderation queue.');
        }
        setAdminKeyInput(saved);
        setActiveKey(saved);
        setLoadouts(Array.isArray(loadoutsData.loadouts) ? loadoutsData.loadouts : []);
        setUsingDevFallbackKey(Boolean(loadoutsData.usingDevFallbackKey));
        setStorageMode(
          loadoutsData.storageMode === 'supabase' || loadoutsData.storageMode === 'local'
            ? loadoutsData.storageMode
            : null
        );
        setVisionConfigured(
          typeof loadoutsData.visionConfigured === 'boolean'
            ? loadoutsData.visionConfigured
            : null
        );
        if (metaRes.ok && Array.isArray(metaData.weapons)) {
          const nextWeapons = metaData.weapons as EffectiveWeaponItem[];
          setWeapons(nextWeapons);
          const freshNotes: Record<string, string> = {};
          for (const w of nextWeapons) {
            freshNotes[w.slug] = w.metaNote;
          }
          setNoteDrafts(freshNotes);
        }
        if (bansRes.ok && Array.isArray(bansData.bans)) {
          setBans(bansData.bans as DeviceBanRecord[]);
        }
      } catch (err) {
        if (controller.signal.aborted || seq !== requestSeqRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setAuthError(err instanceof Error ? err.message : 'Network error.');
      } finally {
        if (seq === requestSeqRef.current) {
          fetchAbortRef.current = null;
        }
      }
    })();

    return () => {
      abortInFlightFetches();
    };
  }, [abortInFlightFetches]);

  async function handleUnlockSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = adminKeyInput.trim();
    if (!trimmed) {
      setAuthError('Enter your admin secret key.');
      return;
    }
    await fetchAdminData(trimmed, false);
  }

  function handleLock() {
    abortInFlightFetches();
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
    }
    setActiveKey(null);
    setStorageMode(null);
    setVisionConfigured(null);
    setLoadouts([]);
    setWeapons([]);
    setBans([]);
    setNoteDrafts({});
    setAdminKeyInput('');
    setUnlocking(false);
    setRefreshing(false);
    setAuthError(null);
    setActionError(null);
    setBusyIds(new Set());
    setBusySlugs(new Set());
    setBusyBanIds(new Set());
    setConfirmDeleteId(null);
    setConfirmResetAllMeta(false);
    setConfirmUnbanId(null);
  }

  function markBusy(id: string, busy: boolean) {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function markSlugBusy(slug: string, busy: boolean) {
    setBusySlugs((prev) => {
      const next = new Set(prev);
      if (busy) next.add(slug);
      else next.delete(slug);
      return next;
    });
  }

  function flashSlugSaved(slug: string) {
    setSavedSlugs((prev) => {
      const next = new Set(prev);
      next.add(slug);
      return next;
    });
    window.setTimeout(() => {
      setSavedSlugs((prev) => {
        const next = new Set(prev);
        next.delete(slug);
        return next;
      });
    }, 1500);
  }

  function markBanBusy(id: string, busy: boolean) {
    setBusyBanIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function handlePatchLoadout(
    id: string,
    payload: { isFeaturedMeta?: boolean; clearReports?: boolean }
  ) {
    if (!activeKey) return;
    const seqAtStart = requestSeqRef.current;
    setActionError(null);
    markBusy(id, true);
    try {
      const res = await fetch('/api/admin/loadouts', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-key': activeKey,
        },
        body: JSON.stringify({ id, ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      if (requestSeqRef.current !== seqAtStart) return;
      if (res.status === 401) {
        handleLock();
        setAuthError('Session expired or key rejected.');
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'Moderation update failed.');
      }
      if (data.loadout) {
        setLoadouts((prev) =>
          prev.map((item) => (item.id === id ? (data.loadout as LoadoutRecord) : item))
        );
      }
    } catch (err) {
      if (requestSeqRef.current !== seqAtStart) return;
      setActionError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      if (requestSeqRef.current === seqAtStart) {
        markBusy(id, false);
      }
    }
  }

  async function handleDeleteLoadout(id: string) {
    if (!activeKey) return;
    const seqAtStart = requestSeqRef.current;
    setActionError(null);
    markBusy(id, true);
    try {
      const res = await fetch(`/api/admin/loadouts?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'x-admin-key': activeKey },
      });
      const data = await res.json().catch(() => ({}));
      if (requestSeqRef.current !== seqAtStart) return;
      if (res.status === 401) {
        handleLock();
        setAuthError('Session expired or key rejected.');
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'Could not delete loadout.');
      }
      setLoadouts((prev) => prev.filter((item) => item.id !== id));
      setConfirmDeleteId(null);
    } catch (err) {
      if (requestSeqRef.current !== seqAtStart) return;
      setActionError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      if (requestSeqRef.current === seqAtStart) {
        markBusy(id, false);
      }
    }
  }

  async function handlePatchMeta(
    weapon: EffectiveWeaponItem,
    patch: { mpTier?: MetaTierSetting; brTier?: MetaTierSetting; metaNote?: string }
  ) {
    if (!activeKey) return;
    const seqAtStart = requestSeqRef.current;
    const nextMpTier = patch.mpTier ?? weapon.mpTier;
    const nextBrTier = patch.brTier ?? weapon.brTier;
    const nextMetaNote = patch.metaNote !== undefined ? patch.metaNote.trim() : weapon.metaNote;

    setActionError(null);
    markSlugBusy(weapon.slug, true);

    // Optimistic update
    const prevWeapon = weapon;
    setWeapons((prev) =>
      prev.map((w) =>
        w.slug === weapon.slug
          ? {
              ...w,
              mpTier: nextMpTier,
              brTier: nextBrTier,
              metaNote: nextMetaNote,
              isOverridden: true,
            }
          : w
      )
    );

    try {
      const res = await fetch('/api/admin/meta', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-key': activeKey,
        },
        body: JSON.stringify({
          slug: weapon.slug,
          mpTier: nextMpTier,
          brTier: nextBrTier,
          metaNote: nextMetaNote,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (requestSeqRef.current !== seqAtStart) return;
      if (res.status === 401) {
        handleLock();
        setAuthError('Session expired or key rejected.');
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'Could not update weapon meta tier.');
      }

      if (Array.isArray(data.weapons)) {
        const nextList = data.weapons as EffectiveWeaponItem[];
        syncWeaponsState(nextList);
        const updated = nextList.find((item) => item.slug === weapon.slug);
        if (updated) {
          setNoteDrafts((prev) => ({ ...prev, [weapon.slug]: updated.metaNote }));
        }
      } else if (data.weapon) {
        const updated = data.weapon as EffectiveWeaponItem;
        setWeapons((prev) => prev.map((w) => (w.slug === weapon.slug ? updated : w)));
        setNoteDrafts((prev) => ({ ...prev, [weapon.slug]: updated.metaNote }));
      }
      flashSlugSaved(weapon.slug);
    } catch (err) {
      if (requestSeqRef.current !== seqAtStart) return;
      // Roll back optimistic state
      setWeapons((prev) => prev.map((w) => (w.slug === prevWeapon.slug ? prevWeapon : w)));
      setActionError(err instanceof Error ? err.message : 'Meta update failed.');
    } finally {
      if (requestSeqRef.current === seqAtStart) {
        markSlugBusy(weapon.slug, false);
      }
    }
  }

  async function handleResetWeaponMeta(slug: string) {
    if (!activeKey) return;
    const seqAtStart = requestSeqRef.current;
    setActionError(null);
    markSlugBusy(slug, true);
    try {
      const res = await fetch(`/api/admin/meta?slug=${encodeURIComponent(slug)}`, {
        method: 'DELETE',
        headers: { 'x-admin-key': activeKey },
      });
      const data = await res.json().catch(() => ({}));
      if (requestSeqRef.current !== seqAtStart) return;
      if (res.status === 401) {
        handleLock();
        setAuthError('Session expired or key rejected.');
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'Could not reset weapon tier.');
      }
      if (Array.isArray(data.weapons)) {
        const nextList = data.weapons as EffectiveWeaponItem[];
        setWeapons(nextList);
        const resetWeapon = nextList.find((w) => w.slug === slug);
        if (resetWeapon) {
          setNoteDrafts((prev) => ({ ...prev, [slug]: resetWeapon.metaNote }));
        }
      }
      flashSlugSaved(slug);
    } catch (err) {
      if (requestSeqRef.current !== seqAtStart) return;
      setActionError(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      if (requestSeqRef.current === seqAtStart) {
        markSlugBusy(slug, false);
      }
    }
  }

  async function handleResetAllMeta() {
    if (!activeKey) return;
    const seqAtStart = requestSeqRef.current;
    setActionError(null);
    setResettingAllMeta(true);
    try {
      const res = await fetch('/api/admin/meta?all=true', {
        method: 'DELETE',
        headers: { 'x-admin-key': activeKey },
      });
      const data = await res.json().catch(() => ({}));
      if (requestSeqRef.current !== seqAtStart) return;
      if (res.status === 401) {
        handleLock();
        setAuthError('Session expired or key rejected.');
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'Could not reset meta overrides.');
      }
      if (Array.isArray(data.weapons)) {
        const nextList = data.weapons as EffectiveWeaponItem[];
        setWeapons(nextList);
        const freshNotes: Record<string, string> = {};
        for (const w of nextList) {
          freshNotes[w.slug] = w.metaNote;
        }
        setNoteDrafts(freshNotes);
      }
      setConfirmResetAllMeta(false);
    } catch (err) {
      if (requestSeqRef.current !== seqAtStart) return;
      setActionError(err instanceof Error ? err.message : 'Reset all failed.');
    } finally {
      if (requestSeqRef.current === seqAtStart) {
        setResettingAllMeta(false);
      }
    }
  }

  async function handleUnbanDevice(id: string) {
    if (!activeKey) return;
    const seqAtStart = requestSeqRef.current;
    setActionError(null);
    markBanBusy(id, true);
    try {
      const res = await fetch(`/api/admin/bans?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'x-admin-key': activeKey },
      });
      const data = await res.json().catch(() => ({}));
      if (requestSeqRef.current !== seqAtStart) return;
      if (res.status === 401) {
        handleLock();
        setAuthError('Session expired or key rejected.');
        return;
      }
      if (!res.ok) {
        throw new Error(data.error || 'Could not unban device.');
      }
      setBans((prev) => prev.filter((item) => item.id !== id));
      setConfirmUnbanId(null);
    } catch (err) {
      if (requestSeqRef.current !== seqAtStart) return;
      setActionError(err instanceof Error ? err.message : 'Unban failed.');
    } finally {
      if (requestSeqRef.current === seqAtStart) {
        markBanBusy(id, false);
      }
    }
  }

  async function handleCopyCode(item: LoadoutRecord) {
    if (!item.gunsmithCode) return;
    const ok = await copyTextWithFallback(item.gunsmithCode);
    if (ok) {
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId(null), 1600);
    }
  }

  const kpis = useMemo(() => {
    const reported = loadouts.filter((l) => l.reports > 0).length;
    const featured = loadouts.filter((l) => l.isFeaturedMeta).length;
    const sTierMeta = weapons.filter((w) => w.mpTier === 'S' || w.brTier === 'S').length;
    const overriddenCount = weapons.filter((w) => w.isOverridden).length;
    return {
      total: loadouts.length,
      reported,
      featured,
      sTierMeta,
      overriddenCount,
      bannedCount: bans.length,
    };
  }, [loadouts, weapons, bans]);

  const filteredLoadouts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qNorm = normalizeSearch(q);
    return loadouts.filter((item) => {
      if (filter === 'reported' && item.reports <= 0) return false;
      if (filter === 'featured' && !item.isFeaturedMeta) return false;
      if (q) {
        const subMeta =
          item.mode === 'MP' && item.mpSubMode
            ? MP_SUB_MODES.find((m) => m.value === item.mpSubMode)
            : undefined;
        const hay = [
          item.weaponName,
          item.title,
          item.creatorName,
          item.creatorUid ?? '',
          item.tiktokHandle ?? '',
          item.instagramHandle ?? '',
          item.gunsmithCode,
          item.mode,
          GAME_MODE_META[item.mode].label,
          subMeta?.label ?? '',
          subMeta?.shortLabel ?? '',
          item.weaponClass,
        ]
          .join(' ')
          .toLowerCase();
        const matchesRaw = hay.includes(q);
        const matchesNorm = qNorm.length > 0 && normalizeSearch(hay).includes(qNorm);
        if (!matchesRaw && !matchesNorm) return false;
      }
      return true;
    });
  }, [loadouts, filter, search]);

  const filteredWeapons = useMemo(() => {
    const q = metaSearch.trim().toLowerCase();
    const qNorm = normalizeSearch(q);
    return weapons.filter((w) => {
      if (overriddenOnly && !w.isOverridden) return false;
      if (q) {
        const hay = `${w.name} ${w.slug} ${w.weaponClass} ${w.metaNote}`.toLowerCase();
        const matchesRaw = hay.includes(q);
        const matchesNorm = qNorm.length > 0 && normalizeSearch(hay).includes(qNorm);
        if (!matchesRaw && !matchesNorm) return false;
      }
      return true;
    });
  }, [weapons, metaSearch, overriddenOnly]);

  return (
    <div className="min-h-dvh pb-16">
      {/* Sticky Liquid Glass Header */}
      <header className="glass-header safe-top sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-3 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/"
              className="btn-tactical glass-pill inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[#FAFAFA]"
            >
              <ArrowLeft className="size-3.5" />
              <span className="hidden sm:inline">Back to Hub</span>
              <span className="sm:hidden">Hub</span>
            </Link>
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-white/40 bg-white/14 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]">
                <ShieldCheck className="size-4" />
              </span>
              <div className="min-w-0">
                <h1 className="font-display truncate text-balance text-sm font-bold tracking-tight text-[#FAFAFA] uppercase sm:text-base">
                  Moderation Console
                </h1>
                <p className="font-mono-num hidden text-[10px] tracking-[0.16em] text-[#A3A3AD] uppercase sm:block">
                  CODM LOADOUTS // ADMIN GATE
                </p>
              </div>
            </div>
          </div>

          {activeKey && (
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                aria-label="Refresh loadouts"
                onClick={() => void fetchAdminData(activeKey, true)}
                disabled={refreshing}
                className="btn-tactical glass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[#FAFAFA] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
              <button
                type="button"
                onClick={handleLock}
                className="btn-tactical inline-flex items-center gap-1.5 rounded-xl border border-[#F87171]/40 bg-[#F87171]/12 px-3 py-1.5 text-xs font-semibold text-[#F87171] hover:bg-[#F87171]/22"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Lock</span>
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-3 pt-6 sm:px-6">
        {!activeKey ? (
          <section className="glass-modal modal-panel mx-auto mt-8 max-w-md overflow-hidden rounded-2xl">
            <div className="h-[2px] w-full bg-gradient-to-r from-white via-white/35 to-transparent" />
            <div className="p-5 sm:p-6">
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/38 bg-white/14 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]">
                  <KeyRound className="size-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-balance text-lg font-bold tracking-tight text-[#FAFAFA] uppercase">
                    Admin Access Required
                  </h2>
                  <p className="text-pretty text-xs text-[#A3A3AD]">
                    Enter <code className="font-mono-num text-[#FAFAFA]">ADMIN_SECRET_KEY</code> to
                    moderate builds, pick meta tiers, and manage bans.
                  </p>
                </div>
              </div>

              <form onSubmit={handleUnlockSubmit} className="mt-5 space-y-3.5">
                <div>
                  <label
                    htmlFor="admin-secret-input"
                    className="mb-1.5 block text-xs font-semibold text-[#FAFAFA]"
                  >
                    Admin Secret Key
                  </label>
                  <div className="relative">
                    <input
                      id="admin-secret-input"
                      type={showKey ? 'text' : 'password'}
                      value={adminKeyInput}
                      onChange={(e) => setAdminKeyInput(e.target.value)}
                      placeholder="Enter secret key..."
                      autoComplete="current-password"
                      className="font-mono-num glass-input w-full rounded-xl py-2.5 pr-10 pl-3 text-sm placeholder:text-[#8E8E98] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((s) => !s)}
                      aria-label={showKey ? 'Hide admin key' : 'Show admin key'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-[#A3A3AD] hover:text-[#FAFAFA]"
                    >
                      {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {authError && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-xl border border-[#F87171]/40 bg-[#F87171]/12 px-3 py-2 text-xs text-[#F87171]"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{authError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={unlocking}
                  className="btn-tactical font-display inline-flex w-full items-center justify-center gap-2 rounded-xl glass-primary px-4 py-2.5 text-sm font-bold tracking-wider uppercase disabled:opacity-50"
                >
                  {unlocking ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Verifying...
                    </>
                  ) : (
                    'Unlock Console'
                  )}
                </button>
              </form>
            </div>
          </section>
        ) : (
          <div className="space-y-4">
            {/* Dev fallback key notice */}
            {usingDevFallbackKey && (
              <div className="glass-panel flex items-start gap-2.5 rounded-2xl border-[#F5A623]/38 bg-[#F5A623]/[0.08] px-4 py-3 text-xs text-[#F5A623]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Running with development fallback key (
                  <code className="font-mono-num font-bold">codm-admin-dev</code>). Set{' '}
                  <code className="font-mono-num">ADMIN_SECRET_KEY</code> before deploying to
                  production.
                </span>
              </div>
            )}

            {/* Compact System Status Strip */}
            <section
              aria-label="System status"
              className="glass-dock flex flex-wrap items-center justify-between gap-2.5 rounded-2xl px-4 py-2.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-num text-[10px] font-semibold tracking-wider text-[#8E8E98] uppercase">
                  System Status
                </span>
                <span
                  className={`font-mono-num inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold ${
                    storageMode === 'supabase'
                      ? 'border-white/25 bg-white/[0.07] text-[#E4E4E7]'
                      : 'border-white/14 bg-white/[0.05] text-[#FAFAFA]'
                  }`}
                >
                  <Database className="size-3.5 shrink-0" />
                  <span>
                    Storage:{' '}
                    {storageMode === 'supabase'
                      ? 'Supabase Live'
                      : storageMode === 'local'
                        ? 'Local Vault'
                        : 'Checking…'}
                  </span>
                </span>
                <span
                  className={`font-mono-num inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold ${
                    visionConfigured
                      ? 'border-white/25 bg-white/[0.07] text-[#E4E4E7]'
                      : 'border-white/14 bg-white/[0.05] text-[#A3A3AD]'
                  }`}
                >
                  <ScanLine className="size-3.5 shrink-0" />
                  <span>
                    Gemini Vision:{' '}
                    {visionConfigured === true
                      ? 'Active'
                      : visionConfigured === false
                        ? 'Off'
                        : 'Checking…'}
                  </span>
                </span>
              </div>

              <button
                type="button"
                onClick={() => void fetchAdminData(activeKey, true)}
                disabled={refreshing}
                className="btn-tactical glass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-medium text-[#FAFAFA] disabled:opacity-50"
              >
                <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Refresh Status</span>
              </button>
            </section>

            {/* 4-Card Glass KPI Strip */}
            <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-4">
              <div className="glass-panel rounded-2xl p-3.5 sm:p-4">
                <div className="font-mono-num text-[10px] tracking-wider text-[#A3A3AD] uppercase">
                  Total Loadouts
                </div>
                <div className="font-mono-num mt-1 text-xl font-bold text-[#FAFAFA] sm:text-2xl">
                  {kpis.total}
                </div>
              </div>
              <div className="glass-panel rounded-2xl border-[#F87171]/30 p-3.5 sm:p-4">
                <div className="font-mono-num text-[10px] tracking-wider text-[#A3A3AD] uppercase">
                  Reported
                </div>
                <div
                  className={`font-mono-num mt-1 text-xl font-bold sm:text-2xl ${
                    kpis.reported > 0 ? 'text-[#F87171]' : 'text-[#FAFAFA]'
                  }`}
                >
                  {kpis.reported}
                </div>
              </div>
              <div className="glass-panel rounded-2xl border-white/30 p-3.5 sm:p-4">
                <div className="font-mono-num text-[10px] tracking-wider text-[#A3A3AD] uppercase">
                  S-Tier Meta
                </div>
                <div className="font-mono-num mt-1 text-xl font-bold text-white sm:text-2xl">
                  {kpis.sTierMeta}
                </div>
              </div>
              <div className="glass-panel rounded-2xl border-[#F87171]/30 p-3.5 sm:p-4">
                <div className="font-mono-num text-[10px] tracking-wider text-[#A3A3AD] uppercase">
                  Banned Devices
                </div>
                <div
                  className={`font-mono-num mt-1 text-xl font-bold sm:text-2xl ${
                    kpis.bannedCount > 0 ? 'text-[#F87171]' : 'text-[#FAFAFA]'
                  }`}
                >
                  {kpis.bannedCount}
                </div>
              </div>
            </section>

            {/* 3-Tab Liquid Glass Switcher */}
            <div
              role="tablist"
              aria-label="Admin sections"
              className="glass-dock grid grid-cols-3 gap-1.5 rounded-2xl p-1.5 sm:inline-grid sm:w-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'loadouts'}
                onClick={() => setActiveTab('loadouts')}
                className={`btn-tactical font-display inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold tracking-wider uppercase sm:px-4 ${
                  activeTab === 'loadouts'
                    ? 'glass-primary'
                    : 'text-[#A3A3AD] hover:bg-white/[0.05] hover:text-[#FAFAFA]'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Loadouts</span>
                <span
                  className={`font-mono-num hidden rounded-md px-1.5 py-0.2 text-[10px] sm:inline ${
                    activeTab === 'loadouts'
                      ? 'bg-black/15 text-black'
                      : 'bg-white/[0.08] text-[#FAFAFA]/85'
                  }`}
                >
                  {kpis.total}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'meta'}
                onClick={() => setActiveTab('meta')}
                className={`btn-tactical font-display inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold tracking-wider uppercase sm:px-4 ${
                  activeTab === 'meta'
                    ? 'glass-primary'
                    : 'text-[#A3A3AD] hover:bg-white/[0.05] hover:text-[#FAFAFA]'
                }`}
              >
                <Flame className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Meta Picker</span>
                {kpis.overriddenCount > 0 && (
                  <span
                    className={`font-mono-num hidden rounded-md px-1.5 py-0.2 text-[10px] sm:inline ${
                      activeTab === 'meta'
                        ? 'bg-black/15 text-black'
                        : 'bg-white/16 text-white'
                    }`}
                  >
                    {kpis.overriddenCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'bans'}
                onClick={() => setActiveTab('bans')}
                className={`btn-tactical font-display inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold tracking-wider uppercase sm:px-4 ${
                  activeTab === 'bans'
                    ? 'glass-primary'
                    : 'text-[#A3A3AD] hover:bg-white/[0.05] hover:text-[#FAFAFA]'
                }`}
              >
                <ShieldBan className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Banned Devices</span>
                <span
                  className={`font-mono-num hidden rounded-md px-1.5 py-0.2 text-[10px] sm:inline ${
                    activeTab === 'bans'
                      ? 'bg-black/15 text-black'
                      : kpis.bannedCount > 0
                        ? 'bg-[#F87171]/20 text-[#F87171]'
                        : 'bg-white/[0.08] text-[#FAFAFA]/85'
                  }`}
                >
                  {kpis.bannedCount}
                </span>
              </button>
            </div>

            {actionError && (
              <div
                role="alert"
                className="glass-panel flex items-center justify-between gap-2 rounded-2xl border-[#F87171]/40 bg-[#F87171]/10 px-4 py-2.5 text-xs text-[#F87171]"
              >
                <span>{actionError}</span>
                <button
                  type="button"
                  onClick={() => setActionError(null)}
                  aria-label="Dismiss error"
                  className="rounded p-0.5 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB 1: LOADOUTS MODERATION QUEUE                               */}
            {/* ============================================================== */}
            {activeTab === 'loadouts' && (
              <div className="space-y-4">
                <div className="glass-dock flex flex-col gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div
                    role="group"
                    aria-label="Moderation filter"
                    className="glass-recess inline-flex rounded-xl p-1"
                  >
                    {(
                      [
                        { id: 'all', label: `All (${kpis.total})` },
                        { id: 'reported', label: `Reported (${kpis.reported})` },
                        { id: 'featured', label: `Featured (${kpis.featured})` },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={filter === t.id}
                        onClick={() => setFilter(t.id)}
                        className={`btn-tactical font-mono-num flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold sm:flex-initial ${
                          filter === t.id
                            ? 'glass-primary'
                            : 'text-[#A3A3AD] hover:text-[#FAFAFA]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full sm:max-w-xs">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#A3A3AD]" />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter weapon, creator, UID, code..."
                      aria-label="Filter moderation list"
                      className="glass-input w-full rounded-xl py-1.5 pr-8 pl-8 text-xs placeholder:text-[#8E8E98] focus:outline-none"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        aria-label="Clear search"
                        className="absolute top-1/2 right-2 -translate-y-1/2 text-[#A3A3AD] hover:text-[#FAFAFA]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {filteredLoadouts.length === 0 ? (
                  <div className="glass-panel rounded-2xl border-dashed border-white/18 p-10 text-center">
                    <p className="text-pretty text-sm text-[#A3A3AD]">
                      No loadouts match this moderation view.
                    </p>
                    {(filter !== 'all' || search.trim()) && (
                      <button
                        type="button"
                        onClick={() => {
                          setFilter('all');
                          setSearch('');
                        }}
                        className="btn-tactical glass-pill mt-3 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-[#FAFAFA] hover:border-white/45 hover:text-white"
                      >
                        Show All Loadouts
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredLoadouts.map((item) => {
                      const isBusy = busyIds.has(item.id);
                      const previewUrl = item.thumbnailUrl || item.imageUrl;
                      const isConfirmingDelete = confirmDeleteId === item.id;
                      const subtitle = formatLoadoutSubtitle(item.weaponName, item.title);
                      const modeMeta = GAME_MODE_META[item.mode];
                      const mpSubMeta =
                        item.mode === 'MP' && item.mpSubMode
                          ? MP_SUB_MODES.find((m) => m.value === item.mpSubMode)
                          : undefined;

                      return (
                        <article
                          key={item.id}
                          className={`glass-card flex flex-col gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:justify-between ${
                            item.reports > 0
                              ? 'border-[#F87171]/40'
                              : item.isFeaturedMeta
                                ? 'border-white/32'
                                : ''
                          }`}
                        >
                          {/* Left: Full-Frame Recessed Thumbnail + Metadata */}
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            <div className="glass-recess flex h-12 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-black">
                              {previewUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={previewUrl}
                                  alt={`${item.weaponName} thumbnail`}
                                  className="h-full w-full object-contain"
                                />
                              ) : (
                                <Crosshair className="h-4 w-4 text-[#8E8E98]" />
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  title={modeMeta.label}
                                  className="font-display inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase border-white/18 bg-black/45 text-white"
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={modeMeta.icon}
                                    alt=""
                                    className="h-3.5 w-auto shrink-0 object-contain"
                                  />
                                  {item.mode}
                                </span>
                                {mpSubMeta && (
                                  <span
                                    title={mpSubMeta.label}
                                    className="font-mono-num inline-flex items-center gap-1.5 rounded-md border border-white/16 bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold text-[#FAFAFA]"
                                  >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={mpSubMeta.icon}
                                      alt=""
                                      className="h-3 w-auto shrink-0 object-contain"
                                    />
                                    {mpSubMeta.shortLabel}
                                  </span>
                                )}
                                <span className="font-mono-num rounded-md border border-white/12 bg-white/[0.045] px-1.5 py-0.5 text-[10px] text-[#FAFAFA] uppercase">
                                  {item.weaponClass}
                                </span>
                                {item.isFeaturedMeta && (
                                  <span className="font-mono-num inline-flex items-center gap-1 rounded-md border border-white/40 bg-white/15 px-1.5 py-0.5 text-[10px] font-bold text-white uppercase">
                                    <Star className="h-2.5 w-2.5 fill-current text-[#F5A623]" />
                                    Featured Meta
                                  </span>
                                )}
                                {item.reports > 0 && (
                                  <span className="font-mono-num inline-flex items-center gap-1 rounded-md border border-[#F87171]/40 bg-[#F87171]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#F87171] uppercase">
                                    <Flag className="h-2.5 w-2.5" />
                                    {item.reports} {item.reports === 1 ? 'Report' : 'Reports'}
                                  </span>
                                )}
                              </div>

                              <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
                                <h2 className="font-display truncate text-balance text-base font-bold tracking-tight text-[#FAFAFA] uppercase">
                                  {item.weaponName}
                                </h2>
                                {subtitle && <span className="truncate text-xs text-[#A3A3AD]">{subtitle}</span>}
                              </div>

                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#A3A3AD]">
                                <span>by {item.creatorName}</span>
                                {item.creatorUid && (
                                  <span className="font-mono-num text-[10px] text-[#8E8E98]">
                                    UID {item.creatorUid}
                                  </span>
                                )}
                                {item.tiktokHandle && (
                                  <a
                                    href={`https://www.tiktok.com/@${encodeURIComponent(item.tiktokHandle)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-mono-num text-[10px] text-[#A3A3AD] hover:text-[#FAFAFA]"
                                  >
                                    TT @{item.tiktokHandle}
                                  </a>
                                )}
                                {item.instagramHandle && (
                                  <a
                                    href={`https://www.instagram.com/${encodeURIComponent(item.instagramHandle)}/`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-mono-num text-[10px] text-[#A3A3AD] hover:text-[#FAFAFA]"
                                  >
                                    IG @{item.instagramHandle}
                                  </a>
                                )}
                                <span className="font-mono-num inline-flex items-center gap-1 text-[#FAFAFA]/85">
                                  <ThumbsUp className="h-3 w-3 text-[#A3A3AD]" />
                                  {item.upvotes}
                                </span>
                                {item.gunsmithCode && (
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyCode(item)}
                                    className={`btn-tactical font-mono-num inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] ${
                                      copiedId === item.id ? 'border-white glass-primary' : 'glass-pill text-white'
                                    }`}
                                  >
                                    {copiedId === item.id ? (
                                      <>
                                        <Check className="h-2.5 w-2.5" />
                                        <span>Copied</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-2.5 w-2.5" />
                                        {item.gunsmithCode}
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Right: Moderation Controls */}
                          <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handlePatchLoadout(item.id, {
                                  isFeaturedMeta: !item.isFeaturedMeta,
                                })
                              }
                              className={`btn-tactical inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                                item.isFeaturedMeta
                                  ? 'border-white/45 bg-white/15 text-white hover:bg-white/24'
                                  : 'glass-pill text-[#FAFAFA] hover:border-white/45 hover:text-white'
                              }`}
                            >
                              <Star
                                className={`h-3.5 w-3.5 ${item.isFeaturedMeta ? 'fill-current' : ''}`}
                              />
                              {item.isFeaturedMeta ? 'Unfeature' : 'Feature Meta'}
                            </button>

                            {item.reports > 0 && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handlePatchLoadout(item.id, { clearReports: true })
                                }
                                className="btn-tactical inline-flex items-center gap-1.5 rounded-xl border border-white/35 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/18 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Clear Reports
                              </button>
                            )}

                            {isConfirmingDelete ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleDeleteLoadout(item.id)}
                                  className="btn-tactical inline-flex items-center gap-1 rounded-xl border border-[#F87171]/60 bg-[#F87171] px-3 py-1.5 text-xs font-bold text-black hover:bg-[#fca5a5] disabled:opacity-50"
                                >
                                  {isBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-3.5 w-3.5" />
                                  )}
                                  Confirm Delete
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="btn-tactical glass-pill rounded-xl px-2.5 py-1.5 text-xs text-[#FAFAFA]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(item.id)}
                                className="btn-tactical glass-pill inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-medium text-[#A3A3AD] hover:border-[#F87171]/45 hover:text-[#F87171] disabled:opacity-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Delete
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB 2: LIVE META PICKER                                        */}
            {/* ============================================================== */}
            {activeTab === 'meta' && (
              <div className="space-y-4">
                <div className="glass-dock flex flex-col gap-3 rounded-2xl p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="relative w-full sm:max-w-xs">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#A3A3AD]" />
                      <input
                        type="search"
                        value={metaSearch}
                        onChange={(e) => setMetaSearch(e.target.value)}
                        placeholder="Search weapon or class..."
                        aria-label="Filter weapons in Meta Picker"
                        className="glass-input w-full rounded-xl py-1.5 pr-8 pl-8 text-xs placeholder:text-[#8E8E98] focus:outline-none"
                      />
                      {metaSearch && (
                        <button
                          type="button"
                          onClick={() => setMetaSearch('')}
                          aria-label="Clear weapon search"
                          className="absolute top-1/2 right-2 -translate-y-1/2 text-[#A3A3AD] hover:text-[#FAFAFA]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      aria-pressed={overriddenOnly}
                      onClick={() => setOverriddenOnly((v) => !v)}
                      className={`btn-tactical font-mono-num inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                        overriddenOnly
                          ? 'border-white/50 bg-white/16 text-white'
                          : 'glass-pill text-[#A3A3AD] hover:text-[#FAFAFA]'
                      }`}
                    >
                      Edited Only ({kpis.overriddenCount})
                    </button>
                  </div>

                  {/* Top-right Reset All Defaults (inline 2-click confirm) */}
                  <div className="flex shrink-0 items-center justify-end gap-1.5">
                    {confirmResetAllMeta ? (
                      <>
                        <button
                          type="button"
                          disabled={resettingAllMeta}
                          onClick={() => void handleResetAllMeta()}
                          className="btn-tactical inline-flex items-center gap-1.5 rounded-xl border border-[#F87171]/60 bg-[#F87171] px-3 py-1.5 text-xs font-bold text-black hover:bg-[#fca5a5] disabled:opacity-50"
                        >
                          {resettingAllMeta ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3.5 w-3.5" />
                          )}
                          Confirm Reset All
                        </button>
                        <button
                          type="button"
                          disabled={resettingAllMeta}
                          onClick={() => setConfirmResetAllMeta(false)}
                          className="btn-tactical glass-pill rounded-xl px-2.5 py-1.5 text-xs text-[#FAFAFA]"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={kpis.overriddenCount === 0}
                        onClick={() => setConfirmResetAllMeta(true)}
                        className="btn-tactical glass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-[#A3A3AD] hover:border-[#F87171]/45 hover:text-[#F87171] disabled:opacity-35"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reset All Defaults
                      </button>
                    )}
                  </div>
                </div>

                {filteredWeapons.length === 0 ? (
                  <div className="glass-panel rounded-2xl border-dashed border-white/18 p-10 text-center">
                    <p className="text-pretty text-sm text-[#A3A3AD]">
                      No weapons match this filter.
                    </p>
                    {(metaSearch.trim() || overriddenOnly) && (
                      <button
                        type="button"
                        onClick={() => {
                          setMetaSearch('');
                          setOverriddenOnly(false);
                        }}
                        className="btn-tactical glass-pill mt-3 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-[#FAFAFA] hover:border-white/45 hover:text-white"
                      >
                        Reset Weapon Filter
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredWeapons.map((w) => {
                      const isBusy = busySlugs.has(w.slug);
                      const isSaved = savedSlugs.has(w.slug);
                      const noteDraft = noteDrafts[w.slug] ?? w.metaNote;
                      const noteDirty = noteDraft.trim() !== w.metaNote.trim();

                      return (
                        <article
                          key={w.slug}
                          className={`glass-card space-y-3 rounded-2xl p-3.5 sm:p-4 ${
                            w.isOverridden ? 'border-white/35' : ''
                          }`}
                        >
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                            {/* Weapon Header */}
                            <div className="flex min-w-0 items-center justify-between gap-2 lg:justify-start">
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <h2 className="font-display truncate text-balance text-base font-bold tracking-tight text-[#FAFAFA] uppercase">
                                  {w.name}
                                </h2>
                                <span className="font-mono-num rounded-md border border-white/12 bg-white/[0.05] px-1.5 py-0.5 text-[10px] font-semibold text-[#A3A3AD] uppercase">
                                  {w.weaponClass}
                                </span>
                                {w.isOverridden && (
                                  <span className="font-mono-num rounded-md border border-white/40 bg-white/14 px-1.5 py-0.5 text-[10px] font-bold text-white uppercase">
                                    Edited
                                  </span>
                                )}
                                {isBusy && (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                                )}
                                {!isBusy && isSaved && (
                                  <span className="font-mono-num inline-flex items-center gap-1 text-[10px] font-semibold text-white">
                                    <Check className="h-3 w-3 text-emerald-400" />
                                    Saved
                                  </span>
                                )}
                              </div>

                              {w.isOverridden && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleResetWeaponMeta(w.slug)}
                                  className="btn-tactical glass-pill inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#A3A3AD] hover:border-[#F87171]/45 hover:text-[#F87171] disabled:opacity-40"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  Reset
                                </button>
                              )}
                            </div>

                            {/* Instant MP & BR Tier Pickers */}
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                              {/* MP Tier Segmented Buttons */}
                              <div className="flex items-center justify-between gap-2 sm:justify-start">
                                <span className="font-mono-num inline-flex items-center gap-1 text-[10px] font-semibold tracking-wider text-white uppercase">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={GAME_MODE_META.MP.icon}
                                    alt=""
                                    className="h-3.5 w-auto shrink-0 object-contain"
                                  />
                                  MP
                                </span>
                                <div
                                  role="group"
                                  aria-label={`${w.name} MP Tier`}
                                  className="glass-recess inline-flex rounded-xl p-1"
                                >
                                  {META_TIER_SETTINGS.map((tierOpt) => (
                                    <button
                                      key={tierOpt}
                                      type="button"
                                      disabled={isBusy}
                                      aria-pressed={w.mpTier === tierOpt}
                                      onClick={() => {
                                        if (w.mpTier !== tierOpt) {
                                          void handlePatchMeta(w, { mpTier: tierOpt });
                                        }
                                      }}
                                      className={`btn-tactical font-mono-num rounded-lg border px-2.5 py-1 text-[11px] font-bold uppercase disabled:opacity-50 ${tierButtonClass(
                                        tierOpt,
                                        w.mpTier === tierOpt
                                      )}`}
                                    >
                                      {tierOpt}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {/* BR Tier Segmented Buttons */}
                              <div className="flex items-center justify-between gap-2 sm:justify-start">
                                <span className="font-mono-num inline-flex items-center gap-1 text-[10px] font-semibold tracking-wider text-white uppercase">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={GAME_MODE_META.BR.icon}
                                    alt=""
                                    className="h-3.5 w-auto shrink-0 object-contain"
                                  />
                                  BR
                                </span>
                                <div
                                  role="group"
                                  aria-label={`${w.name} BR Tier`}
                                  className="glass-recess inline-flex rounded-xl p-1"
                                >
                                  {META_TIER_SETTINGS.map((tierOpt) => (
                                    <button
                                      key={tierOpt}
                                      type="button"
                                      disabled={isBusy}
                                      aria-pressed={w.brTier === tierOpt}
                                      onClick={() => {
                                        if (w.brTier !== tierOpt) {
                                          void handlePatchMeta(w, { brTier: tierOpt });
                                        }
                                      }}
                                      className={`btn-tactical font-mono-num rounded-lg border px-2.5 py-1 text-[11px] font-bold uppercase disabled:opacity-50 ${tierButtonClass(
                                        tierOpt,
                                        w.brTier === tierOpt
                                      )}`}
                                    >
                                      {tierOpt}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* Editable Compact Meta Note */}
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (!isBusy && noteDirty) {
                                void handlePatchMeta(w, { metaNote: noteDraft });
                              }
                            }}
                            className="flex flex-col gap-2 border-t border-white/[0.08] pt-2.5 sm:flex-row sm:items-center"
                          >
                            <label htmlFor={`meta-note-${w.slug}`} className="sr-only">
                              {w.name} meta note
                            </label>
                            <input
                              id={`meta-note-${w.slug}`}
                              type="text"
                              value={noteDraft}
                              onChange={(e) =>
                                setNoteDrafts((prev) => ({
                                  ...prev,
                                  [w.slug]: e.target.value,
                                }))
                              }
                              maxLength={220}
                              placeholder="Short meta description shown in tier list..."
                              className="glass-input min-w-0 flex-1 rounded-xl px-3 py-1.5 text-xs placeholder:text-[#8E8E98] focus:outline-none"
                            />
                            <button
                              type="submit"
                              disabled={isBusy || !noteDirty}
                              className={`btn-tactical inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold disabled:opacity-40 ${
                                noteDirty
                                  ? 'border-white/50 bg-white/16 text-white hover:bg-white/24'
                                  : 'glass-pill text-[#A3A3AD]'
                              }`}
                            >
                              <Save className="h-3.5 w-3.5" />
                              Save Note
                            </button>
                          </form>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ============================================================== */}
            {/* TAB 3: BANNED DEVICES (3-DAY NSFW AUTO-BANS)                   */}
            {/* ============================================================== */}
            {activeTab === 'bans' && (
              <div className="space-y-3">
                {bans.length === 0 ? (
                  <div className="glass-panel flex flex-col items-center justify-center rounded-2xl border-dashed border-white/18 px-6 py-12 text-center">
                    <div className="flex size-11 items-center justify-center rounded-2xl border border-white/35 bg-white/12 text-white">
                      <ShieldCheck className="size-5" />
                    </div>
                    <h2 className="font-display mt-3 text-balance text-base font-bold tracking-tight text-[#FAFAFA] uppercase">
                      No Active Device Bans
                    </h2>
                    <p className="mt-1 max-w-md text-pretty text-xs text-[#A3A3AD]">
                      Devices flagged for NSFW/sexual uploads receive an automatic 3-day upload ban and will appear here.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('loadouts')}
                      className="btn-tactical glass-pill mt-4 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-[#FAFAFA] hover:border-white/45 hover:text-white"
                    >
                      Back to Loadouts Queue
                    </button>
                  </div>
                ) : (
                  bans.map((ban) => {
                    const isBusy = busyBanIds.has(ban.id);
                    const isConfirming = confirmUnbanId === ban.id;
                    const maskedDevice = maskHash(ban.deviceIdHash);
                    const maskedIp = maskHash(ban.ipHash);

                    return (
                      <article
                        key={ban.id}
                        className="glass-card flex flex-col gap-3 rounded-2xl border-[#F87171]/35 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-num inline-flex items-center gap-1 rounded-md border border-[#F87171]/40 bg-[#F87171]/15 px-2 py-0.5 text-[10px] font-bold text-[#FCA5A5] uppercase">
                              <ShieldBan className="h-3 w-3" />
                              Active Ban
                            </span>
                            <span className="font-mono-num inline-flex items-center gap-1 rounded-md border border-[#F5A623]/35 bg-[#F5A623]/12 px-2 py-0.5 text-[10px] font-semibold text-[#F5A623]">
                              <Clock className="h-3 w-3" />
                              {formatTimeRemaining(ban.expiresAt)}
                            </span>
                          </div>

                          <p className="text-pretty text-sm font-medium text-[#FAFAFA]">
                            {ban.reason}
                          </p>

                          <div className="font-mono-num flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#A3A3AD]">
                            {maskedDevice && (
                              <span className="rounded border border-white/10 bg-black/55 px-1.5 py-0.5 text-[10px] text-[#FAFAFA]/85">
                                Device: {maskedDevice}
                              </span>
                            )}
                            {maskedIp && (
                              <span className="rounded border border-white/10 bg-black/55 px-1.5 py-0.5 text-[10px] text-[#FAFAFA]/85">
                                IP: {maskedIp}
                              </span>
                            )}
                            <span>Banned: {formatTimestamp(ban.bannedAt)}</span>
                            <span>Expires: {formatTimestamp(ban.expiresAt)}</span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5 sm:justify-end">
                          {isConfirming ? (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleUnbanDevice(ban.id)}
                                className="btn-tactical inline-flex items-center gap-1.5 rounded-xl border border-white glass-primary px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                )}
                                Confirm Unban
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmUnbanId(null)}
                                className="btn-tactical glass-pill rounded-xl px-2.5 py-1.5 text-xs text-[#FAFAFA]"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmUnbanId(ban.id)}
                              className="btn-tactical glass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-[#FAFAFA] hover:border-white/45 hover:text-white disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Unban
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
