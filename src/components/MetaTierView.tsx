'use client';

import { useState } from 'react';
import { ArrowRight, Search, X } from 'lucide-react';
import { CODM_WEAPONS } from '@/lib/codm-catalog';
import {
  GAME_MODE_META,
  type EffectiveWeaponItem,
  type GameMode,
  type LoadoutRecord,
  type MetaTier,
} from '@/lib/types';

interface MetaTierViewProps {
  loadouts: LoadoutRecord[];
  weapons?: EffectiveWeaponItem[];
  onSelectWeapon: (weaponSlug: string, mode: GameMode) => void;
}

const TIER_CONFIG: Array<{ tier: MetaTier; title: string; subtitle: string }> = [
  { tier: 'S', title: 'S-Tier Meta', subtitle: 'Dominant ranked and scrim picks.' },
];

function normalizeSearch(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function MetaTierView({ loadouts, weapons, onSelectWeapon }: MetaTierViewProps) {
  const [mode, setMode] = useState<GameMode>('MP');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const weaponList: EffectiveWeaponItem[] = weapons ?? CODM_WEAPONS;

  const countByWeapon = new Map<string, number>();
  for (const item of loadouts) {
    if (item.mode === mode) {
      countByWeapon.set(item.weaponSlug, (countByWeapon.get(item.weaponSlug) ?? 0) + 1);
    }
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const normalizedAlpha = normalizeSearch(normalizedQuery);
  const matchesQuery = (w: EffectiveWeaponItem) => {
    if (!normalizedQuery) return true;
    const hay = `${w.name} ${w.slug} ${w.weaponClass} ${w.metaNote}`.toLowerCase();
    if (hay.includes(normalizedQuery)) return true;
    return normalizedAlpha.length > 0 && normalizeSearch(hay).includes(normalizedAlpha);
  };

  const activeModeWeapons = weaponList.filter((w) => {
    const wTier = mode === 'BR' ? w.brTier : w.mpTier;
    return wTier !== 'OFF';
  });

  const totalMatchingWeapons = activeModeWeapons.filter(matchesQuery).length;

  return (
    <section aria-labelledby="meta-title" className="space-y-5 sm:space-y-6">
      <header className="flex flex-col gap-4 border-b border-[#E4E4E7] pb-5 dark:border-[#27272A] lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="font-mono-num text-[11px] font-semibold tracking-[0.14em] text-[#52525B] uppercase dark:text-[#A1A1AA]">
            CODM Competitive Index
          </p>
          <h1
            id="meta-title"
            className="font-display mt-1 text-3xl leading-none font-bold tracking-tight text-[#09090B] dark:text-[#FAFAFA] sm:text-5xl"
          >
            S-Tier Meta
          </h1>
          <p className="mt-2 text-sm text-[#52525B] dark:text-[#A1A1AA]">
            {mode === 'MP' ? 'Multiplayer Ranked' : 'Battle Royale'} · {totalMatchingWeapons}{' '}
            {totalMatchingWeapons === 1 ? 'weapon' : 'weapons'}
          </p>
        </div>

        <div className="flex w-full min-w-0 flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <div
            role="group"
            aria-label="Tier list game mode"
            className="grid w-full grid-cols-2 gap-1 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-1 dark:border-[#27272A] dark:bg-[#111114] sm:inline-flex sm:w-auto"
          >
            {(['MP', 'BR'] as const).map((value) => {
              const active = mode === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMode(value)}
                  className={`btn-tactile inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-3.5 text-xs font-semibold sm:min-h-9 ${
                    active
                      ? 'bg-[#09090B] text-white dark:bg-[#FAFAFA] dark:text-[#09090B]'
                      : 'text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-[#18181B] dark:hover:text-[#FAFAFA]'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={GAME_MODE_META[value].icon}
                    alt=""
                    className="h-4 w-auto shrink-0 object-contain"
                  />
                  <span>{value === 'MP' ? 'MP Ranked' : 'BR Isolated'}</span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full min-w-0 sm:w-64">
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
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search meta weapons"
              aria-label="Search meta weapons"
              className="armory-search min-h-11 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] pr-10 pl-10 text-base text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:outline-none dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA] dark:placeholder:text-[#A1A1AA] dark:focus:border-[#FAFAFA] sm:min-h-10 sm:pr-9 sm:text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear gun search"
                className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-[#52525B] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] sm:size-7"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {totalMatchingWeapons === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D4D4D8] bg-[#FAFAFA] p-10 text-center dark:border-[#3F3F46] dark:bg-[#111114]">
          <p className="text-pretty text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
            {normalizedQuery
              ? `No tracked ${mode} meta weapons match "${searchQuery.trim()}".`
              : `No weapons are currently active in the ${mode} Meta Tier List.`}
          </p>
          {normalizedQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="btn-tactile mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-[#09090B] px-4 text-xs font-semibold text-white hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]"
            >
              Clear Search
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setMode(mode === 'MP' ? 'BR' : 'MP')}
              className="btn-tactile mt-4 inline-flex min-h-11 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]"
            >
              Switch to {mode === 'MP' ? 'BR Isolated' : 'MP Ranked'}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {TIER_CONFIG.map(({ tier, title, subtitle }) => {
            const tierWeapons = activeModeWeapons.filter((weapon) => {
              const weaponTier = mode === 'BR' ? weapon.brTier : weapon.mpTier;
              return weaponTier === tier && matchesQuery(weapon);
            });
            if (tierWeapons.length === 0) return null;

            return (
              <section
                key={tier}
                aria-labelledby={`tier-${tier}`}
                className="blueprint-grid grid min-w-0 gap-4 rounded-2xl border border-[#E4E4E7] p-4 dark:border-[#27272A] sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-5 sm:p-5 lg:grid-cols-[13rem_minmax(0,1fr)]"
              >
                <header className="flex min-w-0 items-center gap-4 border-b border-[#E4E4E7] px-1 pb-3.5 dark:border-[#27272A] sm:flex-col sm:items-start sm:gap-2.5 sm:border-r sm:border-b-0 sm:pr-5 sm:pb-0">
                  <h2
                    id={`tier-${tier}`}
                    className="font-display shrink-0 text-5xl leading-none font-bold tracking-tight text-[#09090B] dark:text-[#FAFAFA] sm:text-7xl lg:text-8xl"
                  >
                    <span className="sr-only">Tier </span>
                    {tier}
                  </h2>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 sm:block">
                      <p className="text-sm font-bold text-[#09090B] dark:text-[#FAFAFA]">{title}</p>
                      <span className="font-mono-num shrink-0 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA] sm:hidden">
                        {tierWeapons.length}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
                      {subtitle}
                    </p>
                    <p className="font-mono-num mt-2 hidden text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA] sm:block">
                      {tierWeapons.length} {tierWeapons.length === 1 ? 'weapon' : 'weapons'}
                    </p>
                  </div>
                </header>

                <ul className="grid content-start grid-cols-1 gap-2.5 lg:grid-cols-2 xl:grid-cols-3">
                  {tierWeapons.map((weapon) => {
                    const buildCount = countByWeapon.get(weapon.slug) ?? 0;
                    const { damage, fireRate, mobility } = weapon.baseStats;

                    return (
                      <li key={weapon.slug} className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onSelectWeapon(weapon.slug, mode)}
                          title={`${weapon.metaNote} · DMG ${damage} · ROF ${fireRate} · MOB ${mobility}`}
                          className="card-interactive group flex min-h-16 w-full min-w-0 items-center gap-3 rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] px-3.5 py-3 text-left dark:border-[#27272A] dark:bg-[#111114]"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span className="font-display wrap-anywhere text-[15px] font-bold text-[#09090B] dark:text-[#FAFAFA] sm:text-sm">
                                {weapon.name}
                              </span>
                              <span className="font-mono-num rounded border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.2 text-[10px] font-medium text-[#52525B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]">
                                {weapon.weaponClass}
                              </span>
                              {weapon.slug === 'signal-50' && (
                                <span className="font-mono-num rounded bg-[#09090B] px-1.5 py-0.2 text-[9px] font-bold text-white uppercase dark:bg-[#FAFAFA] dark:text-[#09090B]">
                                  NEW
                                </span>
                              )}
                            </span>
                            <span className="mt-1 block line-clamp-2 text-[11px] leading-snug text-[#52525B] dark:text-[#A1A1AA] sm:line-clamp-1">
                              {weapon.metaNote}
                            </span>
                            <span className="sr-only">
                              Damage {damage}, Fire Rate {fireRate}, Mobility {mobility}
                            </span>
                          </span>

                          <span className="font-mono-num shrink-0 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-1 text-[10px] font-semibold whitespace-nowrap text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                            {buildCount} {buildCount === 1 ? 'build' : 'builds'}
                          </span>

                          <ArrowRight
                            aria-hidden="true"
                            className="size-4 shrink-0 text-[#52525B] transition-transform duration-150 ease-out group-hover:translate-x-0.5 group-hover:text-[#09090B] motion-reduce:transform-none dark:text-[#A1A1AA] dark:group-hover:text-[#FAFAFA] sm:size-3.5"
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}
