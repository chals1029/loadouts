'use client';

import { useState } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { CODM_WEAPONS } from '@/lib/codm-catalog';
import {
  GAME_MODE_META,
  STAT_META,
  type EffectiveWeaponItem,
  type GameMode,
  type LoadoutRecord,
  type MetaTier,
} from '@/lib/types';
import { ModeIcon } from './armory-ui';

interface MetaTierViewProps {
  loadouts: LoadoutRecord[];
  weapons?: EffectiveWeaponItem[];
  onSelectWeapon: (weaponSlug: string, mode: GameMode) => void;
}

type MetaCategory = 'MP_SCRIMS' | 'MP_RANK' | 'BR';

const META_CATEGORIES: Array<{
  value: MetaCategory;
  shortLabel: string;
  label: string;
  fullTitle: string;
  tierSubtitle: string;
  gameMode: GameMode;
}> = [
  {
    value: 'MP_SCRIMS',
    shortLabel: 'Scrims',
    label: 'MP Scrims',
    fullTitle: 'MP Scrims & Tournament',
    tierSubtitle: 'Competitive scrim & tournament picks',
    gameMode: 'MP',
  },
  {
    value: 'MP_RANK',
    shortLabel: 'MP Rank',
    label: 'MP Ranked',
    fullTitle: 'Multiplayer Ranked',
    tierSubtitle: 'Dominant ranked ladder picks',
    gameMode: 'MP',
  },
  {
    value: 'BR',
    shortLabel: 'BR',
    label: 'Battle Royale',
    fullTitle: 'Battle Royale',
    tierSubtitle: 'Dominant Battle Royale picks',
    gameMode: 'BR',
  },
];

function normalizeSearch(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function tierForCategory(weapon: EffectiveWeaponItem, category: MetaCategory): MetaTier | 'OFF' {
  if (category === 'MP_SCRIMS') return weapon.mpScrimTier === 'S' ? 'S' : 'OFF';
  if (category === 'BR') return weapon.brTier;
  return weapon.mpTier;
}

export function MetaTierView({ loadouts, weapons, onSelectWeapon }: MetaTierViewProps) {
  const [category, setCategory] = useState<MetaCategory>('MP_SCRIMS');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const activeCategory = META_CATEGORIES.find((c) => c.value === category) ?? META_CATEGORIES[0];
  const mode: GameMode = activeCategory.gameMode;
  const weaponList: EffectiveWeaponItem[] = weapons ?? CODM_WEAPONS;

  const buildsByWeapon = new Map<string, { count: number; top: LoadoutRecord }>();
  for (const item of loadouts) {
    if (item.mode !== mode) continue;
    const entry = buildsByWeapon.get(item.weaponSlug);
    if (!entry) {
      buildsByWeapon.set(item.weaponSlug, { count: 1, top: item });
      continue;
    }
    entry.count += 1;
    if (item.upvotes > entry.top.upvotes) entry.top = item;
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const normalizedAlpha = normalizeSearch(normalizedQuery);
  const matchesQuery = (w: EffectiveWeaponItem) => {
    if (!normalizedQuery) return true;
    const hay = `${w.name} ${w.slug} ${w.weaponClass} ${w.metaNote}`.toLowerCase();
    if (hay.includes(normalizedQuery)) return true;
    return normalizedAlpha.length > 0 && normalizeSearch(hay).includes(normalizedAlpha);
  };

  const activeModeWeapons = weaponList.filter((w) => tierForCategory(w, category) !== 'OFF');

  const totalMatchingWeapons = activeModeWeapons.filter(matchesQuery).length;
  const nextCategory =
    META_CATEGORIES[(META_CATEGORIES.findIndex((c) => c.value === category) + 1) % META_CATEGORIES.length];

  return (
    <section aria-labelledby="meta-title" className="space-y-5">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1
            id="meta-title"
            className="font-display text-3xl leading-none font-bold text-ink md:text-4xl"
          >
            Meta Tiers
          </h1>
          <p role="status" className="mt-2 text-sm text-muted">
            {activeCategory.fullTitle}, {totalMatchingWeapons}{' '}
            {totalMatchingWeapons === 1 ? 'weapon' : 'weapons'}
          </p>
        </div>

        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
          <div
            role="group"
            aria-label="Tier list game mode"
            className="grid grid-cols-3 gap-1 rounded border border-line bg-surface p-1"
          >
            {META_CATEGORIES.map((item) => {
              const active = category === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(item.value)}
                  className={`btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-sm px-2.5 text-sm font-semibold whitespace-nowrap sm:gap-2 sm:px-3.5 ${
                    active ? 'bg-ink text-canvas' : 'text-muted hover:bg-raised hover:text-ink'
                  }`}
                >
                  <ModeIcon src={GAME_MODE_META[item.gameMode].icon} className="h-4 shrink-0" />
                  <span className="sm:hidden">{item.shortLabel}</span>
                  <span className="hidden sm:inline">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="relative min-w-0 sm:w-64">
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
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search meta weapons"
              aria-label="Search meta weapons"
              className="armory-search min-h-11 w-full rounded border border-line bg-surface pr-11 pl-10 text-base text-ink placeholder:text-muted focus-visible:-outline-offset-1! sm:min-h-[3.375rem] sm:text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear meta search"
                className="absolute top-1/2 right-0 grid size-11 -translate-y-1/2 place-items-center rounded text-muted hover:text-ink"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </header>

      {totalMatchingWeapons === 0 ? (
        <div className="rounded-md border border-line bg-surface px-6 py-14 text-center">
          <p className="text-pretty text-ink">
            {normalizedQuery
              ? `No tracked ${activeCategory.fullTitle} meta weapons match "${searchQuery.trim()}".`
              : `No weapons are currently active in the ${activeCategory.fullTitle} tier list.`}
          </p>
          <button
            type="button"
            onClick={() =>
              normalizedQuery ? setSearchQuery('') : setCategory(nextCategory.value)
            }
            className="btn-tactile mt-4 inline-flex min-h-11 items-center justify-center rounded bg-ink px-4 text-sm font-semibold text-canvas hover:bg-ink/85"
          >
            {normalizedQuery ? 'Clear search' : `Switch to ${nextCategory.fullTitle}`}
          </button>
        </div>
      ) : (
        <section
          aria-labelledby="tier-S"
          className="overflow-hidden rounded-md border border-line bg-surface md:grid md:grid-cols-[7rem_minmax(0,1fr)] lg:grid-cols-[9rem_minmax(0,1fr)]"
        >
          <header className="flex items-center gap-3 bg-gold px-4 py-2 text-[#09090B] md:flex-col md:items-start md:justify-between md:py-4">
            <h2
              id="tier-S"
              className="font-display text-5xl leading-none font-bold md:text-8xl"
            >
              S
              <span className="sr-only"> Tier</span>
            </h2>
            <p className="text-sm leading-snug font-semibold">{activeCategory.tierSubtitle}</p>
          </header>

          <ul className="divide-y divide-line">
            {activeModeWeapons.filter(matchesQuery).map((weapon) => {
                  const builds = buildsByWeapon.get(weapon.slug);
                  const buildCount = builds?.count ?? 0;
                  const thumb = builds?.top.thumbnailUrl || builds?.top.imageUrl;

                  return (
                    <li key={weapon.slug}>
                      <button
                        type="button"
                        onClick={() => onSelectWeapon(weapon.slug, mode)}
                        className="btn-tactile group flex w-full min-w-0 items-center gap-4 p-3 text-left hover:bg-raised focus-visible:-outline-offset-4! sm:p-4"
                      >
                        <span className="hidden aspect-[20/9] w-44 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-well text-xs text-[#A1A1AA] sm:flex">
                          {thumb ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={thumb}
                              alt=""
                              loading="lazy"
                              className="h-full w-full object-contain"
                            />
                          ) : buildCount > 0 ? (
                            'No screenshot'
                          ) : (
                            'No builds yet'
                          )}
                        </span>

                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-baseline gap-x-2.5">
                            <span className="font-display text-xl leading-tight font-bold wrap-anywhere text-ink md:text-2xl">
                              {weapon.name}
                            </span>
                            <span className="text-[13px] text-muted">{weapon.weaponClass}</span>
                            {weapon.slug === 'signal-50' && (
                              <span className="rounded-sm bg-ink px-1.5 text-xs font-bold text-canvas">
                                NEW
                              </span>
                            )}
                          </span>
                          <span className="mt-1 line-clamp-2 text-[13px] leading-snug text-pretty text-muted">
                            {weapon.metaNote}
                          </span>
                          <span className="mt-1.5 block text-[13px] font-semibold text-ink lg:hidden">
                            {buildCount} {buildCount === 1 ? 'build' : 'builds'}
                          </span>
                        </span>

                        <span className="hidden shrink-0 gap-5 xl:flex">
                          {STAT_META.map(({ key, label, short }) => (
                            <span key={key} className="w-8">
                              <span className="block text-xs text-muted" aria-hidden="true">
                                {short}
                              </span>
                              <span className="sr-only">{label}</span>
                              <span className="font-display block text-lg leading-tight font-semibold tabular-nums text-ink">
                                {weapon.baseStats[key]}
                              </span>
                            </span>
                          ))}
                        </span>

                        <span className="hidden w-18 shrink-0 text-right text-sm font-semibold text-ink lg:block">
                          {buildCount} {buildCount === 1 ? 'build' : 'builds'}
                        </span>
                        <ChevronRight
                          aria-hidden="true"
                          className="size-5 shrink-0 text-muted group-hover:text-ink"
                        />
                      </button>
                    </li>
                  );
                })}
          </ul>
        </section>
      )}
    </section>
  );
}
