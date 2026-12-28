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
import { ThemeToggle } from '@/components/ThemeToggle';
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
  return `${trimmed.slice(0, 12)}...`;
}

function normalizeSearch(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function tierButtonClass(tier: MetaTierSetting, active: boolean): string {
  if (!active) {
    return 'border-transparent text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]';
  }
  if (tier === 'OFF') {
    return 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/45 dark:bg-rose-950/70 dark:text-rose-200';
  }
  return 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]';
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
    } else {
      setActionError('Could not copy Gunsmith code. Please copy manually.');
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
    <div className="min-h-dvh bg-[#FFFFFF] pb-16 text-[#09090B] dark:bg-[#09090B] dark:text-[#FAFAFA]">
      {/* Crisp Flat Editorial Sticky Header */}
      <header className="safe-header sticky top-0 z-30 border-b border-[#E4E4E7] bg-[#FFFFFF] dark:border-[#27272A] dark:bg-[#09090B]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/"
              className="btn-tactile inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#09090B] hover:border-[#A1A1AA] hover:bg-[#FAFAFA] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA] dark:hover:border-[#52525B] dark:hover:bg-[#18181B]"
            >
              <ArrowLeft className="size-3.5" />
              <span className="hidden sm:inline">Back to Hub</span>
              <span className="sm:hidden">Hub</span>
            </Link>

            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                <ShieldCheck className="size-4" />
              </span>
              <div className="min-w-0">
                <h1 className="font-display truncate text-balance text-sm font-bold tracking-tight text-[#09090B] uppercase dark:text-[#FAFAFA] sm:text-base">
                  Moderation Console
                </h1>
                <p className="font-mono-num hidden text-[10px] tracking-[0.14em] text-[#52525B] uppercase dark:text-[#A1A1AA] sm:block">
                  CODM LOADOUTS / ADMIN GATE
                </p>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <ThemeToggle />

            {activeKey && (
              <>
                <button
                  type="button"
                  aria-label="Refresh loadouts"
                  onClick={() => void fetchAdminData(activeKey, true)}
                  disabled={refreshing}
                  className="btn-tactile inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#09090B] hover:border-[#A1A1AA] hover:bg-[#FAFAFA] disabled:opacity-50 dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA] dark:hover:border-[#52525B] dark:hover:bg-[#18181B]"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={handleLock}
                  className="btn-tactile inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 text-xs font-semibold text-rose-800 hover:bg-rose-100 dark:border-rose-500/45 dark:bg-rose-950/60 dark:text-rose-200 dark:hover:bg-rose-950"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>Lock</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
        {!activeKey ? (
          <section className="modal-panel mx-auto mt-8 max-w-md overflow-hidden rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] dark:border-[#27272A] dark:bg-[#111114]">
            <div className="p-5 sm:p-6">
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                  <KeyRound className="size-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-balance text-lg font-bold tracking-tight text-[#09090B] uppercase dark:text-[#FAFAFA]">
                    Admin Access Required
                  </h2>
                  <p className="text-pretty text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    Enter <code className="font-mono-num text-[#09090B] dark:text-[#FAFAFA]">ADMIN_SECRET_KEY</code> to
                    moderate builds, pick meta tiers, and manage bans.
                  </p>
                </div>
              </div>

              <form onSubmit={handleUnlockSubmit} className="mt-5 space-y-3.5">
                <div>
                  <label
                    htmlFor="admin-secret-input"
                    className="mb-1.5 block text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]"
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
                      className="font-mono-num min-h-11 w-full rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] py-2 pr-10 pl-3 text-base text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:bg-[#FFFFFF] focus:outline-none dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:placeholder:text-[#A1A1AA] dark:focus:border-[#FAFAFA] dark:focus:bg-[#09090B] sm:text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((s) => !s)}
                      aria-label={showKey ? 'Hide admin key' : 'Show admin key'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
                    >
                      {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {authError && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800 dark:border-rose-500/45 dark:bg-rose-950/60 dark:text-rose-200"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{authError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={unlocking}
                  className="btn-tactile font-display inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#09090B] px-4 py-2.5 text-sm font-bold tracking-wide text-white uppercase hover:bg-[#27272A] disabled:opacity-50 dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]"
                >
                  {unlocking ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Verifying...</span>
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
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200">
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
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] px-4 py-2.5 dark:border-[#27272A] dark:bg-[#111114]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono-num text-[10px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#A1A1AA]">
                  System Status
                </span>
                <span className="font-mono-num inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-1 text-xs font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                  <Database className="size-3.5 shrink-0" />
                  <span>
                    Storage:{' '}
                    {storageMode === 'supabase'
                      ? 'Supabase Live'
                      : storageMode === 'local'
                        ? 'Local Vault'
                        : 'Checking...'}
                  </span>
                </span>
                <span className="font-mono-num inline-flex items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-1 text-xs font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                  <ScanLine className="size-3.5 shrink-0" />
                  <span>
                    Gemini Vision:{' '}
                    {visionConfigured === true
                      ? 'Active'
                      : visionConfigured === false
                        ? 'Off'
                        : 'Checking...'}
                  </span>
                </span>
              </div>

              <button
                type="button"
                onClick={() => void fetchAdminData(activeKey, true)}
                disabled={refreshing}
                className="btn-tactile inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#09090B] hover:border-[#A1A1AA] disabled:opacity-50 dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:hover:border-[#52525B]"
              >
                <RefreshCw className={`size-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Refresh Status</span>
              </button>
            </section>

            {/* 4-Card Editorial KPI Strip */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
              <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-4 dark:border-[#27272A] dark:bg-[#111114]">
                <div className="font-mono-num text-[10px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#A1A1AA]">
                  Total Loadouts
                </div>
                <div className="font-mono-num mt-1 text-2xl font-bold text-[#09090B] dark:text-[#FAFAFA]">
                  {kpis.total}
                </div>
              </div>
              <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-4 dark:border-[#27272A] dark:bg-[#111114]">
                <div className="font-mono-num text-[10px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#A1A1AA]">
                  Reported
                </div>
                <div
                  className={`font-mono-num mt-1 text-2xl font-bold ${
                    kpis.reported > 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-[#09090B] dark:text-[#FAFAFA]'
                  }`}
                >
                  {kpis.reported}
                </div>
              </div>
              <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-4 dark:border-[#27272A] dark:bg-[#111114]">
                <div className="font-mono-num text-[10px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#A1A1AA]">
                  S-Tier Meta
                </div>
                <div className="font-mono-num mt-1 text-2xl font-bold text-[#09090B] dark:text-[#FAFAFA]">
                  {kpis.sTierMeta}
                </div>
              </div>
              <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-4 dark:border-[#27272A] dark:bg-[#111114]">
                <div className="font-mono-num text-[10px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#A1A1AA]">
                  Banned Devices
                </div>
                <div
                  className={`font-mono-num mt-1 text-2xl font-bold ${
                    kpis.bannedCount > 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-[#09090B] dark:text-[#FAFAFA]'
                  }`}
                >
                  {kpis.bannedCount}
                </div>
              </div>
            </section>

            {/* 3-Tab Switcher */}
            <div
              role="tablist"
              aria-label="Admin sections"
              className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-1.5 dark:border-[#27272A] dark:bg-[#111114] sm:inline-grid sm:w-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'loadouts'}
                onClick={() => setActiveTab('loadouts')}
                className={`btn-tactile font-display inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold tracking-wider uppercase sm:px-4 ${
                  activeTab === 'loadouts'
                    ? 'bg-[#09090B] text-white dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-[#18181B] dark:hover:text-[#FAFAFA]'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Loadouts</span>
                <span
                  className={`font-mono-num hidden rounded px-1.5 py-0.2 text-[10px] sm:inline ${
                    activeTab === 'loadouts'
                      ? 'bg-white/20 text-white dark:bg-black/15 dark:text-[#09090B]'
                      : 'bg-[#E4E4E7] text-[#09090B] dark:bg-[#27272A] dark:text-[#FAFAFA]'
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
                className={`btn-tactile font-display inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold tracking-wider uppercase sm:px-4 ${
                  activeTab === 'meta'
                    ? 'bg-[#09090B] text-white dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-[#18181B] dark:hover:text-[#FAFAFA]'
                }`}
              >
                <Flame className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Meta Picker</span>
                {kpis.overriddenCount > 0 && (
                  <span
                    className={`font-mono-num hidden rounded px-1.5 py-0.2 text-[10px] sm:inline ${
                      activeTab === 'meta'
                        ? 'bg-white/20 text-white dark:bg-black/15 dark:text-[#09090B]'
                        : 'bg-[#E4E4E7] text-[#09090B] dark:bg-[#27272A] dark:text-[#FAFAFA]'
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
                className={`btn-tactile font-display inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold tracking-wider uppercase sm:px-4 ${
                  activeTab === 'bans'
                    ? 'bg-[#09090B] text-white dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-[#18181B] dark:hover:text-[#FAFAFA]'
                }`}
              >
                <ShieldBan className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Banned Devices</span>
                <span
                  className={`font-mono-num hidden rounded px-1.5 py-0.2 text-[10px] sm:inline ${
                    activeTab === 'bans'
                      ? 'bg-white/20 text-white dark:bg-black/15 dark:text-[#09090B]'
                      : kpis.bannedCount > 0
                        ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'
                        : 'bg-[#E4E4E7] text-[#09090B] dark:bg-[#27272A] dark:text-[#FAFAFA]'
                  }`}
                >
                  {kpis.bannedCount}
                </span>
              </button>
            </div>

            {actionError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-500/45 dark:bg-rose-950/60 dark:text-rose-200"
              >
                <span>{actionError}</span>
                <button
                  type="button"
                  onClick={() => setActionError(null)}
                  aria-label="Dismiss error"
                  className="rounded p-0.5 hover:opacity-75"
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
                <div className="flex flex-col gap-3 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-3.5 dark:border-[#27272A] dark:bg-[#111114] sm:flex-row sm:items-center sm:justify-between">
                  <div
                    role="group"
                    aria-label="Moderation filter"
                    className="inline-flex rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] p-1 dark:border-[#27272A] dark:bg-[#18181B]"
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
                        className={`btn-tactile font-mono-num flex-1 rounded-md px-3 py-1.5 text-xs font-semibold sm:flex-initial ${
                          filter === t.id
                            ? 'bg-[#09090B] text-white dark:bg-[#FAFAFA] dark:text-[#09090B]'
                            : 'text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full sm:max-w-xs">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A] dark:text-[#A1A1AA]" />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter weapon, creator, UID, code..."
                      aria-label="Filter moderation list"
                      className="min-h-10 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] py-1.5 pr-8 pl-8 text-sm text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:outline-none dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:placeholder:text-[#A1A1AA] dark:focus:border-[#FAFAFA] sm:text-xs"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        aria-label="Clear search"
                        className="absolute top-1/2 right-2 -translate-y-1/2 text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {filteredLoadouts.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#D4D4D8] bg-[#FAFAFA] p-10 text-center dark:border-[#3F3F46] dark:bg-[#111114]">
                    <p className="text-pretty text-sm text-[#52525B] dark:text-[#A1A1AA]">
                      No loadouts match this moderation view.
                    </p>
                    {(filter !== 'all' || search.trim()) && (
                      <button
                        type="button"
                        onClick={() => {
                          setFilter('all');
                          setSearch('');
                        }}
                        className="btn-tactile mt-3 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]"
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
                          className={`flex flex-col gap-3 rounded-2xl border bg-[#FFFFFF] p-4 dark:bg-[#111114] sm:flex-row sm:items-center sm:justify-between ${
                            item.reports > 0
                              ? 'border-rose-300 dark:border-rose-500/45'
                              : item.isFeaturedMeta
                                ? 'border-[#09090B] dark:border-[#FAFAFA]/40'
                                : 'border-[#E4E4E7] dark:border-[#27272A]'
                          }`}
                        >
                          {/* Left: Full-Frame Thumbnail + Metadata */}
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            <div className="flex h-12 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#E4E4E7] bg-[#09090B] dark:border-[#27272A]">
                              {previewUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={previewUrl}
                                  alt={`${item.weaponName} thumbnail`}
                                  className="h-full w-full object-contain"
                                />
                              ) : (
                                <Crosshair className="h-4 w-4 text-[#A1A1AA]" />
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  title={modeMeta.label}
                                  className="font-mono-num inline-flex items-center gap-1 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] font-bold text-[#09090B] uppercase dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]"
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
                                    className="font-mono-num inline-flex items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]"
                                  >
                                    <span className="inline-flex shrink-0 items-center justify-center rounded bg-[#18181B] px-1 py-0.5 dark:bg-transparent dark:p-0">
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img
                                        src={mpSubMeta.icon}
                                        alt=""
                                        className="h-3 w-auto shrink-0 object-contain"
                                      />
                                    </span>
                                    {mpSubMeta.shortLabel}
                                  </span>
                                )}
                                <span className="font-mono-num rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] font-medium text-[#52525B] uppercase dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]">
                                  {item.weaponClass}
                                </span>
                                {item.isFeaturedMeta && (
                                  <span className="font-mono-num inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 uppercase dark:border-amber-500/40 dark:bg-amber-950/60 dark:text-amber-300">
                                    <Star className="h-2.5 w-2.5 fill-current" />
                                    Featured Meta
                                  </span>
                                )}
                                {item.reports > 0 && (
                                  <span className="font-mono-num inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-800 uppercase dark:border-rose-500/40 dark:bg-rose-950/60 dark:text-rose-200">
                                    <Flag className="h-2.5 w-2.5" />
                                    {item.reports} {item.reports === 1 ? 'Report' : 'Reports'}
                                  </span>
                                )}
                              </div>

                              <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
                                <h2 className="font-display truncate text-balance text-base font-bold tracking-tight text-[#09090B] uppercase dark:text-[#FAFAFA]">
                                  {item.weaponName}
                                </h2>
                                {subtitle && (
                                  <span className="truncate text-xs text-[#52525B] dark:text-[#A1A1AA]">
                                    {subtitle}
                                  </span>
                                )}
                              </div>

                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                                <span>by {item.creatorName}</span>
                                {item.creatorUid && (
                                  <span className="font-mono-num text-[10px]">
                                    UID {item.creatorUid}
                                  </span>
                                )}
                                {item.tiktokHandle && (
                                  <a
                                    href={`https://www.tiktok.com/@${encodeURIComponent(item.tiktokHandle)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-mono-num text-[10px] hover:text-[#09090B] dark:hover:text-[#FAFAFA]"
                                  >
                                    TT @{item.tiktokHandle}
                                  </a>
                                )}
                                {item.instagramHandle && (
                                  <a
                                    href={`https://www.instagram.com/${encodeURIComponent(item.instagramHandle)}/`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-mono-num text-[10px] hover:text-[#09090B] dark:hover:text-[#FAFAFA]"
                                  >
                                    IG @{item.instagramHandle}
                                  </a>
                                )}
                                <span className="font-mono-num inline-flex items-center gap-1 text-[#09090B] dark:text-[#FAFAFA]">
                                  <ThumbsUp className="h-3 w-3 text-[#52525B] dark:text-[#A1A1AA]" />
                                  {item.upvotes}
                                </span>
                                {item.gunsmithCode && (
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyCode(item)}
                                    className={`btn-tactile font-mono-num inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                                      copiedId === item.id
                                        ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                                        : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]'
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
                                        <span>{item.gunsmithCode}</span>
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
                              className={`btn-tactile inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold disabled:opacity-50 ${
                                item.isFeaturedMeta
                                  ? 'border-[#09090B] bg-[#09090B] text-white hover:bg-[#27272A] dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]'
                                  : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] hover:border-[#A1A1AA] hover:bg-[#FAFAFA] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:hover:border-[#52525B] dark:hover:bg-[#27272A]'
                              }`}
                            >
                              <Star
                                className={`h-3.5 w-3.5 ${item.isFeaturedMeta ? 'fill-current' : ''}`}
                              />
                              <span>{item.isFeaturedMeta ? 'Unfeature' : 'Feature Meta'}</span>
                            </button>

                            {item.reports > 0 && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handlePatchLoadout(item.id, { clearReports: true })
                                }
                                className="btn-tactile inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/40 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-950"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Clear Reports</span>
                              </button>
                            )}

                            {isConfirmingDelete ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleDeleteLoadout(item.id)}
                                  className="btn-tactile inline-flex min-h-9 items-center gap-1 rounded-lg border border-rose-700 bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50 dark:border-rose-500 dark:bg-rose-500 dark:text-[#09090B] dark:hover:bg-rose-400"
                                >
                                  {isBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-3.5 w-3.5" />
                                  )}
                                  <span>Confirm Delete</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="btn-tactile min-h-9 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 text-xs font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(item.id)}
                                className="btn-tactile inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 text-xs font-medium text-[#52525B] hover:border-rose-300 hover:text-rose-700 disabled:opacity-50 dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:border-rose-500/45 dark:hover:text-rose-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Delete</span>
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
                <div className="flex flex-col gap-3 rounded-xl border border-[#E4E4E7] bg-[#FAFAFA] p-3.5 dark:border-[#27272A] dark:bg-[#111114] sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
                    <div className="relative w-full sm:max-w-xs">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A] dark:text-[#A1A1AA]" />
                      <input
                        type="search"
                        value={metaSearch}
                        onChange={(e) => setMetaSearch(e.target.value)}
                        placeholder="Search weapon or class..."
                        aria-label="Filter weapons in Meta Picker"
                        className="min-h-10 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] py-1.5 pr-8 pl-8 text-sm text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:outline-none dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:placeholder:text-[#A1A1AA] dark:focus:border-[#FAFAFA] sm:text-xs"
                      />
                      {metaSearch && (
                        <button
                          type="button"
                          onClick={() => setMetaSearch('')}
                          aria-label="Clear weapon search"
                          className="absolute top-1/2 right-2 -translate-y-1/2 text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      aria-pressed={overriddenOnly}
                      onClick={() => setOverriddenOnly((v) => !v)}
                      className={`btn-tactile font-mono-num inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                        overriddenOnly
                          ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                          : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#52525B] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]'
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
                          className="btn-tactile inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-700 bg-rose-700 px-3 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50 dark:border-rose-500 dark:bg-rose-500 dark:text-[#09090B] dark:hover:bg-rose-400"
                        >
                          {resettingAllMeta ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3.5 w-3.5" />
                          )}
                          <span>Confirm Reset All</span>
                        </button>
                        <button
                          type="button"
                          disabled={resettingAllMeta}
                          onClick={() => setConfirmResetAllMeta(false)}
                          className="btn-tactile min-h-9 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 text-xs font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={kpis.overriddenCount === 0}
                        onClick={() => setConfirmResetAllMeta(true)}
                        className="btn-tactile inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#52525B] hover:border-rose-300 hover:text-rose-700 disabled:opacity-40 dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:border-rose-500/45 dark:hover:text-rose-300"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Reset All Defaults</span>
                      </button>
                    )}
                  </div>
                </div>

                {filteredWeapons.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#D4D4D8] bg-[#FAFAFA] p-10 text-center dark:border-[#3F3F46] dark:bg-[#111114]">
                    <p className="text-pretty text-sm text-[#52525B] dark:text-[#A1A1AA]">
                      No weapons match this filter.
                    </p>
                    {(metaSearch.trim() || overriddenOnly) && (
                      <button
                        type="button"
                        onClick={() => {
                          setMetaSearch('');
                          setOverriddenOnly(false);
                        }}
                        className="btn-tactile mt-3 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]"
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
                          className={`space-y-3 rounded-2xl border bg-[#FFFFFF] p-4 dark:bg-[#111114] ${
                            w.isOverridden
                              ? 'border-[#09090B] dark:border-[#FAFAFA]/40'
                              : 'border-[#E4E4E7] dark:border-[#27272A]'
                          }`}
                        >
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                            {/* Weapon Header */}
                            <div className="flex min-w-0 items-center justify-between gap-2 lg:justify-start">
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <h2 className="font-display truncate text-balance text-base font-bold tracking-tight text-[#09090B] uppercase dark:text-[#FAFAFA]">
                                  {w.name}
                                </h2>
                                <span className="font-mono-num rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] font-semibold text-[#52525B] uppercase dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]">
                                  {w.weaponClass}
                                </span>
                                {w.isOverridden && (
                                  <span className="font-mono-num rounded-md bg-[#09090B] px-1.5 py-0.5 text-[10px] font-bold text-white uppercase dark:bg-[#FAFAFA] dark:text-[#09090B]">
                                    Edited
                                  </span>
                                )}
                                {isBusy && (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#09090B] dark:text-[#FAFAFA]" />
                                )}
                                {!isBusy && isSaved && (
                                  <span className="font-mono-num inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                    <Check className="h-3 w-3" />
                                    Saved
                                  </span>
                                )}
                              </div>

                              {w.isOverridden && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleResetWeaponMeta(w.slug)}
                                  className="btn-tactile inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#52525B] hover:border-rose-300 hover:text-rose-700 disabled:opacity-40 dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:border-rose-500/45 dark:hover:text-rose-300"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  <span>Reset</span>
                                </button>
                              )}
                            </div>

                            {/* Instant MP & BR Tier Pickers */}
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                              <div className="flex items-center justify-between gap-2 sm:justify-start">
                                <span className="font-mono-num inline-flex items-center gap-1 text-[10px] font-semibold tracking-wider text-[#09090B] uppercase dark:text-[#FAFAFA]">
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
                                  className="inline-flex rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-1 dark:border-[#27272A] dark:bg-[#18181B]"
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
                                      className={`btn-tactile font-mono-num rounded-md border px-2.5 py-1 text-[11px] font-bold uppercase disabled:opacity-50 ${tierButtonClass(
                                        tierOpt,
                                        w.mpTier === tierOpt
                                      )}`}
                                    >
                                      {tierOpt}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-2 sm:justify-start">
                                <span className="font-mono-num inline-flex items-center gap-1 text-[10px] font-semibold tracking-wider text-[#09090B] uppercase dark:text-[#FAFAFA]">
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
                                  className="inline-flex rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-1 dark:border-[#27272A] dark:bg-[#18181B]"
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
                                      className={`btn-tactile font-mono-num rounded-md border px-2.5 py-1 text-[11px] font-bold uppercase disabled:opacity-50 ${tierButtonClass(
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
                            className="flex flex-col gap-2 border-t border-[#E4E4E7] pt-3 dark:border-[#27272A] sm:flex-row sm:items-center"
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
                              className="min-h-9 min-w-0 flex-1 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:bg-[#FFFFFF] focus:outline-none dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:placeholder:text-[#A1A1AA] dark:focus:border-[#FAFAFA] dark:focus:bg-[#09090B] sm:text-xs"
                            />
                            <button
                              type="submit"
                              disabled={isBusy || !noteDirty}
                              className={`btn-tactile inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold disabled:opacity-40 ${
                                noteDirty
                                  ? 'border-[#09090B] bg-[#09090B] text-white hover:bg-[#27272A] dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]'
                                  : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#52525B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]'
                              }`}
                            >
                              <Save className="h-3.5 w-3.5" />
                              <span>Save Note</span>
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
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D4D4D8] bg-[#FAFAFA] px-6 py-12 text-center dark:border-[#3F3F46] dark:bg-[#111114]">
                    <div className="flex size-11 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                      <ShieldCheck className="size-5" />
                    </div>
                    <h2 className="font-display mt-3 text-balance text-base font-bold tracking-tight text-[#09090B] uppercase dark:text-[#FAFAFA]">
                      No Active Device Bans
                    </h2>
                    <p className="mt-1 max-w-md text-pretty text-xs text-[#52525B] dark:text-[#A1A1AA]">
                      Devices flagged for NSFW/sexual uploads receive an automatic 3-day upload ban and will appear here.
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('loadouts')}
                      className="btn-tactile mt-4 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]"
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
                        className="flex flex-col gap-3 rounded-2xl border border-rose-300 bg-[#FFFFFF] p-4 dark:border-rose-500/45 dark:bg-[#111114] sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-num inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-800 uppercase dark:border-rose-500/40 dark:bg-rose-950/60 dark:text-rose-200">
                              <ShieldBan className="h-3 w-3" />
                              Active Ban
                            </span>
                            <span className="font-mono-num inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/60 dark:text-amber-200">
                              <Clock className="h-3 w-3" />
                              {formatTimeRemaining(ban.expiresAt)}
                            </span>
                          </div>

                          <p className="text-pretty text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
                            {ban.reason}
                          </p>

                          <div className="font-mono-num flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                            {maskedDevice && (
                              <span className="rounded border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                                Device: {maskedDevice}
                              </span>
                            )}
                            {maskedIp && (
                              <span className="rounded border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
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
                                className="btn-tactile inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#09090B] px-3 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-50 dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]"
                              >
                                {isBusy ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                )}
                                <span>Confirm Unban</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmUnbanId(null)}
                                className="btn-tactile min-h-9 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 text-xs font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmUnbanId(ban.id)}
                              className="btn-tactile inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#09090B] hover:border-[#A1A1AA] hover:bg-[#FAFAFA] disabled:opacity-50 dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:hover:border-[#52525B] dark:hover:bg-[#27272A]"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Unban</span>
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
