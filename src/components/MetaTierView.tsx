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
  { tier: 'S', title: 'Absolute Meta', subtitle: 'Dominant ranked and scrim picks.' },
  { tier: 'A', title: 'Strong Contenders', subtitle: 'Competitive alternatives for specific maps and playstyles.' },
  { tier: 'B', title: 'Situational Picks', subtitle: 'Specialist picks for niche ranges and roles.' },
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
    <section aria-labelledby="meta-title" className="space-y-4 sm:space-y-6">
      <header className="flex flex-col gap-3.5 px-1 pt-1 sm:gap-5 sm:pt-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 id="meta-title" className="font-display text-3xl leading-none font-bold tracking-tight sm:text-5xl">
            Meta Tier List
          </h1>
          <p className="mt-1.5 text-sm text-white/65 sm:mt-2">
            {mode === 'MP' ? 'Multiplayer Ranked' : 'Battle Royale'} · {totalMatchingWeapons} {totalMatchingWeapons === 1 ? 'weapon' : 'weapons'}
          </p>
        </div>
        <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <div role="group" aria-label="Tier list game mode" className="glass-recess grid w-full grid-cols-2 rounded-full p-0.5 sm:inline-flex sm:w-auto">
            {(['MP', 'BR'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                className="btn-tactical rail-option min-h-11 sm:min-h-[2.15rem]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={GAME_MODE_META[value].icon} alt="" className="h-4 w-auto shrink-0 object-contain" />
                {value === 'MP' ? 'MP Ranked' : 'BR Isolated'}
              </button>
            ))}
          </div>
          <div className="relative w-full min-w-0 sm:w-64">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/55" />
            <input
              type="search"
              enterKeyHint="search"
              autoCapitalize="none"
              autoCorrect="off"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search meta weapons"
              aria-label="Search meta weapons"
              className="armory-search glass-input min-h-11 w-full rounded-full pr-10 pl-10 text-base placeholder:text-white/55 sm:min-h-10 sm:pr-9 sm:text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear gun search"
                className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-white/65 hover:text-white sm:size-7"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {totalMatchingWeapons === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center">
          <p className="text-pretty text-sm font-medium text-[#FAFAFA]">
            {normalizedQuery
              ? `No tracked ${mode} meta weapons match “${searchQuery.trim()}”.`
              : `No weapons are currently active in the ${mode} Meta Tier List.`}
          </p>
          {normalizedQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="btn-tactical font-display mt-3 rounded-xl glass-primary px-3.5 py-2 text-xs font-bold tracking-wider uppercase"
            >
              Clear Search
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setMode(mode === 'MP' ? 'BR' : 'MP')}
              className="btn-tactical glass-pill mt-3 rounded-xl px-3.5 py-2 text-xs font-semibold text-[#FAFAFA] hover:border-white/50 hover:text-white"
            >
              Switch to {mode === 'MP' ? 'BR Isolated' : 'MP Ranked'}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3 sm:space-y-4">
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
                className="tier-section grid min-w-0 gap-4 rounded-[1.5rem] p-3.5 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-5 sm:p-5 lg:grid-cols-[12rem_minmax(0,1fr)]"
              >
                <header className="flex min-w-0 items-center gap-3.5 border-b border-white/10 px-1 pb-3 sm:flex-col sm:items-start sm:gap-2 sm:border-r sm:border-b-0 sm:pr-5 sm:pb-0">
                  <h2 id={`tier-${tier}`} className="font-display shrink-0 text-5xl leading-none font-bold tracking-tight sm:text-7xl lg:text-8xl">
                    <span className="sr-only">Tier </span>{tier}
                  </h2>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 sm:block">
                      <p className="text-sm font-semibold">{title}</p>
                      <span className="font-mono-num shrink-0 rounded-full border border-white/12 bg-white/[0.06] px-2 py-0.5 text-[10px] text-white/70 sm:hidden">
                        {tierWeapons.length}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-white/60">{subtitle}</p>
                    <p className="font-mono-num mt-1.5 hidden text-[11px] text-white/55 sm:block">
                      {tierWeapons.length} {tierWeapons.length === 1 ? 'weapon' : 'weapons'}
                    </p>
                  </div>
                </header>

                <ul className="grid content-start grid-cols-1 gap-2 lg:grid-cols-2 xl:grid-cols-3">
                  {tierWeapons.map((weapon) => {
                    const buildCount = countByWeapon.get(weapon.slug) ?? 0;
                    const { damage, fireRate, mobility } = weapon.baseStats;

                    return (
                      <li key={weapon.slug} className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onSelectWeapon(weapon.slug, mode)}
                          title={`${weapon.metaNote} · DMG ${damage} · ROF ${fireRate} · MOB ${mobility}`}
                          className="btn-tactical glass-pill group flex min-h-14 w-full min-w-0 items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left sm:gap-2 sm:px-3 sm:py-2"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                              <span className="font-display wrap-anywhere text-[15px] font-bold sm:text-sm">{weapon.name}</span>
                              <span className="font-mono-num text-[10px] text-white/55">{weapon.weaponClass}</span>
                              {weapon.slug === 'signal-50' && (
                                <span className="font-mono-num rounded-full bg-white px-1.5 text-[9px] font-bold text-black">NEW</span>
                              )}
                            </span>
                            <span className="mt-0.5 block line-clamp-2 text-[11px] leading-snug text-white/65 sm:mt-0 sm:line-clamp-none sm:truncate sm:text-white/60">{weapon.metaNote}</span>
                            <span className="sr-only">Damage {damage}, Fire Rate {fireRate}, Mobility {mobility}</span>
                          </span>
                          <span className="font-mono-num shrink-0 rounded-full border border-white/10 bg-black/35 px-2.5 py-1 text-[10px] whitespace-nowrap text-white/80 sm:px-2 sm:text-white/75">
                            {buildCount} {buildCount === 1 ? 'build' : 'builds'}
                          </span>
                          <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-white/55 transition-transform duration-150 ease-out group-hover:translate-x-0.5 group-hover:text-white motion-reduce:transform-none sm:size-3.5" />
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
