'use client';

import { useState } from 'react';
import {
  Check,
  Copy,
  Expand,
  Flag,
  Hash,
  Star,
  ThumbsUp,
  X,
} from 'lucide-react';
import { findWeaponBySlug } from '@/lib/codm-catalog';
import {
  formatLoadoutHeading,
  formatLoadoutSubtitle,
  GAME_MODE_META,
  MP_SUB_MODES,
  STAT_META,
  type LoadoutRecord,
  type MetaTier,
} from '@/lib/types';

interface WarzoneLoadoutCardProps {
  loadout: LoadoutRecord;
  spotlight?: boolean;
  metaTier?: MetaTier | null;
  upvoted: boolean;
  likeDisabled?: boolean;
  reported: boolean;
  onUpvote: (id: string) => void;
  onReport: (id: string) => void;
  onCopyCode?: (code: string, weaponName: string) => void;
  onCopyUid?: (uid: string, creatorName: string) => void;
  onInspectLoadout?: (loadout: LoadoutRecord) => void;
  onInspectImage?: (url: string, title: string) => void;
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

const TIER_LABELS: Record<MetaTier, string> = { S: 'S META' };

function relativeTime(iso: string): string {
  const parsed = new Date(iso).getTime();
  if (!Number.isFinite(parsed)) return 'Recently';
  const diffMs = Math.max(0, Date.now() - parsed);
  const mins = Math.max(1, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function WarzoneLoadoutCard({
  loadout,
  spotlight = false,
  metaTier,
  upvoted,
  likeDisabled = false,
  reported,
  onUpvote,
  onReport,
  onCopyCode,
  onCopyUid,
  onInspectLoadout,
  onInspectImage,
}: WarzoneLoadoutCardProps) {
  const [copied, setCopied] = useState(false);
  const [uidCopied, setUidCopied] = useState(false);
  const [confirmingReport, setConfirmingReport] = useState(false);

  const weapon = findWeaponBySlug(loadout.weaponSlug);
  const tier: MetaTier | null =
    metaTier !== undefined
      ? metaTier
      : weapon
        ? (loadout.mode === 'BR' ? weapon.brTier : weapon.mpTier) === 'S'
          ? 'S'
          : null
        : loadout.isFeaturedMeta
          ? 'S'
          : null;
  const subtitle = formatLoadoutSubtitle(loadout.weaponName, loadout.title);
  const likeLabel = `${upvoted ? 'Unlike' : 'Like'} ${loadout.weaponName} loadout`;
  const modeMeta = GAME_MODE_META[loadout.mode];
  const mpSubMeta =
    loadout.mode === 'MP' && loadout.mpSubMode
      ? MP_SUB_MODES.find((m) => m.value === loadout.mpSubMode)
      : undefined;

  async function handleCopy() {
    if (!loadout.gunsmithCode) return;
    const ok = await copyTextWithFallback(loadout.gunsmithCode);
    if (ok) {
      setCopied(true);
      onCopyCode?.(loadout.gunsmithCode, loadout.weaponName);
      window.setTimeout(() => setCopied(false), 1800);
    }
  }

  async function handleCopyUid() {
    if (!loadout.creatorUid) return;
    const ok = await copyTextWithFallback(loadout.creatorUid);
    if (ok) {
      setUidCopied(true);
      onCopyUid?.(loadout.creatorUid, loadout.creatorName);
      window.setTimeout(() => setUidCopied(false), 1800);
    }
  }

  function handleInspect() {
    if (onInspectLoadout) {
      onInspectLoadout(loadout);
      return;
    }
    const targetUrl = loadout.imageUrl || displayImage;
    if (targetUrl && onInspectImage) {
      onInspectImage(targetUrl, formatLoadoutHeading(loadout.weaponName, loadout.title));
    }
  }

  const displayImage = spotlight
    ? loadout.imageUrl || loadout.thumbnailUrl
    : loadout.thumbnailUrl || loadout.imageUrl;
  const canInspect = Boolean(displayImage && (onInspectLoadout || onInspectImage));

  const CopyIcon = copied ? Check : Copy;
  const mobileBadges = (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {tier && <span className="media-badge">{TIER_LABELS[tier]}</span>}
      <span title={modeMeta.label} className="media-badge">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={modeMeta.icon} alt="" className="h-3.5 w-auto object-contain" />
        {loadout.mode}
      </span>
      {mpSubMeta && (
        <span title={mpSubMeta.label} className="media-badge">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={mpSubMeta.icon} alt="" className="h-3.5 w-auto object-contain" />
          {mpSubMeta.shortLabel.replaceAll(' / ', '/')}
        </span>
      )}
      {loadout.isFeaturedMeta && (
        <span className="media-badge media-badge-featured">
          <Star className="size-3 fill-current" />
          Featured
        </span>
      )}
    </div>
  );

  const likeButton = (
    <button
      type="button"
      onClick={() => onUpvote(loadout.id)}
      aria-label={likeLabel}
      aria-pressed={upvoted}
      disabled={likeDisabled}
      className={`btn-tactical media-pill inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold tabular-nums disabled:opacity-60 ${upvoted ? 'media-pill-pressed' : ''}`}
    >
      <ThumbsUp className={`size-3.5 ${upvoted ? 'fill-current' : ''}`} />
      {spotlight && <span>{upvoted ? 'Liked' : 'Like'}</span>}
      {loadout.upvotes}
    </button>
  );

  return (
    <article className={`glass-card min-w-0 overflow-hidden rounded-[1.5rem] ${spotlight ? 'spotlight-card grid lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]' : 'flex h-full flex-col'}`}>
      {!spotlight && (
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] bg-black/45 px-3.5 py-2 sm:hidden">
          {mobileBadges}
          <span className="font-mono-num shrink-0 text-[10px] font-medium text-white/50 uppercase">
            {loadout.weaponClass}
          </span>
        </div>
      )}

      <div className="weapon-media relative flex min-w-0 flex-col justify-center">
        <div className="relative aspect-[20/9] w-full">
          {displayImage ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={displayImage}
                alt={`${loadout.weaponName} Gunsmith screenshot`}
                className="absolute inset-0 h-full w-full object-contain"
                loading={spotlight ? 'eager' : 'lazy'}
              />
              {canInspect && (
                <button
                  type="button"
                  onClick={handleInspect}
                  aria-label={`Inspect ${loadout.weaponName} Gunsmith screenshot`}
                  className="group absolute inset-0 cursor-zoom-in focus-visible:-outline-offset-4"
                >
                  <span className="media-pill absolute right-2 bottom-2 inline-flex min-h-7 items-center gap-1 rounded-full px-2 text-[11px] font-semibold transition-transform duration-150 ease-out group-hover:-translate-y-0.5 motion-reduce:transform-none sm:right-4 sm:bottom-4 sm:min-h-8 sm:gap-1.5 sm:px-2.5 sm:text-xs">
                    <Expand className="size-3 sm:size-3.5" />
                    Inspect
                  </span>
                </button>
              )}
            </>
          ) : (
            <div className="absolute inset-0 flex items-center justify-center text-xs text-white/55">
              No Gunsmith screenshot
            </div>
          )}
          <div className={`pointer-events-none absolute inset-x-2.5 top-2.5 items-start justify-between gap-2 sm:inset-x-4 sm:top-4 ${spotlight ? 'flex' : 'hidden sm:flex'}`}>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {spotlight && <span className="media-badge media-pill-pressed">#1 Trending</span>}
              {tier && <span className="media-badge">{TIER_LABELS[tier]}</span>}
              <span title={modeMeta.label} className="media-badge">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={modeMeta.icon} alt="" className="h-3.5 w-auto object-contain" />
                {loadout.mode}
              </span>
              {mpSubMeta && (
                <span title={mpSubMeta.label} className="media-badge">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={mpSubMeta.icon} alt="" className="h-3 w-auto object-contain" />
                  {mpSubMeta.shortLabel}
                </span>
              )}
              {loadout.isFeaturedMeta && (
                <span className="media-badge media-badge-featured">
                  <Star className="size-3 fill-current" />
                  Featured
                </span>
              )}
            </div>
            {!spotlight && <div className="pointer-events-auto">{likeButton}</div>}
          </div>
        </div>
      </div>

      <div className={`flex min-w-0 flex-1 flex-col gap-3 p-3.5 sm:p-5 ${spotlight ? 'spotlight-details lg:p-6' : ''}`}>
        <div className="loadout-title flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h2 className={`font-display wrap-anywhere font-bold leading-none tracking-tight text-white ${spotlight ? 'text-3xl uppercase sm:text-4xl' : 'text-[1.4rem] sm:text-2xl'}`}>
              {loadout.weaponName}
            </h2>
            {subtitle && <p className="mt-1 wrap-anywhere text-xs text-white/65 sm:mt-1.5 sm:text-sm">{subtitle}</p>}
          </div>
          {!spotlight && (
            loadout.gunsmithCode ? (
              <button
                type="button"
                onClick={handleCopy}
                title={loadout.gunsmithCode}
                className="btn-tactical glass-pill hidden min-h-9 min-w-0 max-w-full items-center gap-2 rounded-full px-3 text-xs font-semibold sm:flex"
              >
                <CopyIcon className="size-3.5 shrink-0" />
                <span className="shrink-0">{copied ? 'Copied' : 'Copy Code'}</span>
                <span className="font-mono-num max-w-30 truncate border-l border-white/15 pl-2 text-[10px] text-white/65">
                  {loadout.gunsmithCode}
                </span>
              </button>
            ) : (
              <span className="hidden text-xs text-white/55 sm:inline">No share code attached</span>
            )
          )}
        </div>

        {/* Thumb-sized primary actions on mobile (< sm) */}
        {!spotlight && (
          <div className="flex items-center gap-2 sm:hidden">
            {loadout.gunsmithCode ? (
              <button
                type="button"
                onClick={handleCopy}
                title={loadout.gunsmithCode}
                className="btn-tactical glass-primary flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 rounded-full px-3.5 text-xs font-bold"
              >
                <span className="inline-flex shrink-0 items-center gap-1.5">
                  <CopyIcon className="size-3.5 shrink-0" />
                  <span>{copied ? 'Copied' : 'Copy Code'}</span>
                </span>
                <span className="font-mono-num min-w-0 truncate border-l border-black/15 pl-2 text-[11px] font-semibold text-black/75">
                  {loadout.gunsmithCode}
                </span>
              </button>
            ) : (
              <div className="glass-recess flex min-h-[44px] min-w-0 flex-1 items-center justify-center rounded-full px-3.5 text-xs text-white/55">
                No share code
              </div>
            )}

            <button
              type="button"
              onClick={() => onUpvote(loadout.id)}
              aria-label={likeLabel}
              aria-pressed={upvoted}
              disabled={likeDisabled}
              className={`btn-tactical media-pill inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-bold tabular-nums disabled:opacity-60 ${upvoted ? 'media-pill-pressed' : ''}`}
            >
              <ThumbsUp className={`size-4 ${upvoted ? 'fill-current' : ''}`} />
              <span>{loadout.upvotes}</span>
            </button>
          </div>
        )}

        <div className="loadout-creator flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="max-w-full truncate rounded-full border border-white/10 px-2.5 py-1 text-[11px] font-semibold text-white/85 sm:px-2" title={loadout.creatorName}>
            {loadout.creatorName}
          </span>
          {loadout.creatorUid && (
            <button
              type="button"
              onClick={() => void handleCopyUid()}
              title={`Copy CODM UID: ${loadout.creatorUid}`}
              className={`btn-tactical font-mono-num inline-flex min-h-8 max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium sm:min-h-0 sm:px-2 ${
                uidCopied
                  ? 'border-white/45 bg-white/14 text-white'
                  : 'glass-pill text-[#A3A3AD] hover:border-white/45 hover:text-[#FAFAFA]'
              }`}
            >
              {uidCopied ? (
                <>
                  <Check className="h-2.5 w-2.5 shrink-0" />
                  <span>UID Copied</span>
                </>
              ) : (
                <>
                  <Hash className="h-2.5 w-2.5 shrink-0 text-[#8E8E98]" />
                  <span className="truncate">UID {loadout.creatorUid}</span>
                  <Copy className="h-2.5 w-2.5 shrink-0 opacity-70" />
                </>
              )}
            </button>
          )}

          {loadout.tiktokHandle && (
            <a
              href={`https://www.tiktok.com/@${encodeURIComponent(loadout.tiktokHandle)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-tactical glass-pill inline-flex min-h-8 max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#FAFAFA] hover:border-white/30 hover:text-white sm:min-h-0 sm:px-2"
            >
              <TikTokGlyph className="h-2.5 w-2.5 shrink-0" />
              <span className="truncate">@{loadout.tiktokHandle}</span>
            </a>
          )}

          {loadout.instagramHandle && (
            <a
              href={`https://www.instagram.com/${encodeURIComponent(loadout.instagramHandle)}/`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-tactical glass-pill inline-flex min-h-8 max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#FAFAFA] hover:border-white/30 hover:text-white sm:min-h-0 sm:px-2"
            >
              <InstagramGlyph className="h-2.5 w-2.5 shrink-0" />
              <span className="truncate">@{loadout.instagramHandle}</span>
            </a>
          )}
        </div>

        {loadout.attachments.length > 0 ? (
          <ol aria-label="Gunsmith attachments" className="loadout-attachments grid grid-cols-2 gap-1.5">
            {loadout.attachments.slice(0, 5).map((att, idx, arr) => {
              const spanMobileFull = arr.length % 2 === 1 && idx === arr.length - 1;
              return (
                <li
                  key={`${att.slot}-${idx}`}
                  className={`flex min-w-0 flex-col justify-center rounded-xl border border-white/[0.08] bg-black/35 px-2.5 py-1.5 leading-snug sm:flex-row sm:items-baseline sm:justify-start sm:gap-1.5 sm:rounded-lg sm:bg-black/30 sm:px-2 sm:text-[11px] ${
                    spanMobileFull ? 'col-span-2 sm:col-span-1' : ''
                  }`}
                >
                  <span className="font-mono-num hidden shrink-0 text-[10px] text-white/50 sm:inline">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="font-mono-num text-[9px] font-semibold tracking-wider text-white/50 uppercase sm:hidden">
                    {att.slot}
                  </span>
                  <span className="truncate text-[11px] font-semibold text-white sm:hidden">
                    {att.name}
                  </span>
                  <span className="hidden min-w-0 wrap-anywhere sm:inline">
                    <span className="text-white/65">{att.slot}</span>
                    <span className="text-white/45"> · </span>
                    <span className="font-semibold text-white">{att.name}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="loadout-attachments text-xs text-white/60">
            {displayImage ? 'Attachments shown in the screenshot.' : 'No attachments listed.'}
          </p>
        )}

        <div className="loadout-stats @container" aria-label="Weapon stats">
          <dl className="grid grid-cols-3 gap-1.5 sm:gap-2 @min-[26rem]:grid-cols-6">
            {STAT_META.map(({ key, label, short }) => {
              const stat = loadout.stats?.[key] ?? { value: 50, delta: 0 };
              const value = Math.max(0, Math.min(130, Math.round(stat.value)));
              const barWidth = value / Math.max(115, value) * 100;

              return (
                <div key={key} className="relative min-w-0 overflow-hidden rounded-lg border border-white/[0.10] bg-black/40 px-2 py-1.5 sm:rounded-md sm:px-1.5">
                  <dt className="font-mono-num text-[9px] font-semibold tracking-wide text-white/65" title={label}>
                    <span aria-hidden="true">{short}</span>
                    <span className="sr-only">{label}</span>
                  </dt>
                  <dd className="flex flex-wrap items-baseline gap-x-1 pb-0.5 tabular-nums">
                    <span className="text-sm leading-none font-bold">{value}</span>
                    {stat.delta !== 0 && (
                      <span className={`text-[10px] leading-none font-bold ${stat.delta > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {stat.delta > 0 ? `+${stat.delta}` : stat.delta}
                      </span>
                    )}
                  </dd>
                  <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-white/10">
                    <span className="block h-full bg-white" style={{ width: `${barWidth}%` }} />
                  </span>
                </div>
              );
            })}
          </dl>
        </div>

        {spotlight && (
          <div className="spotlight-actions flex flex-wrap items-center gap-2">
            {loadout.gunsmithCode ? (
              <button
                type="button"
                onClick={handleCopy}
                className="btn-tactical glass-primary inline-flex min-h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold"
              >
                <CopyIcon className="size-4" />
                {copied ? 'Copied' : 'Copy Gunsmith Code'}
              </button>
            ) : (
              <span className="text-xs text-white/55">No share code attached</span>
            )}
            {likeButton}
          </div>
        )}

        <footer className="mt-auto flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-white/10 pt-2 sm:min-h-8">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-white/60">
            <span className="rounded-full bg-white/[0.06] px-2 py-0.5 font-medium text-white/75">{loadout.playstyle}</span>
            <span className="hidden sm:inline">{loadout.weaponClass}</span>
            <time dateTime={loadout.createdAt} suppressHydrationWarning>{relativeTime(loadout.createdAt)}</time>
          </div>
          {confirmingReport && !reported ? (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmingReport(false);
                  onReport(loadout.id);
                }}
                className="btn-tactical min-h-9 rounded-full bg-rose-400/15 px-3 py-1.5 text-xs font-semibold text-rose-300 sm:min-h-0 sm:px-2.5"
              >
                Report?
              </button>
              <button
                type="button"
                onClick={() => setConfirmingReport(false)}
                aria-label="Cancel report"
                className="btn-tactical glass-pill grid size-9 place-items-center rounded-full text-white/70 sm:size-7"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingReport(true)}
              disabled={reported}
              aria-label={reported ? 'Reported for review' : 'Report loadout'}
              className={`btn-tactical inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] sm:min-h-7 sm:px-2 ${reported ? 'text-rose-300' : 'text-white/55 hover:bg-white/5 hover:text-white'}`}
            >
              <Flag className="size-3" />
              {reported ? 'Reported' : 'Report'}
            </button>
          )}
        </footer>
      </div>
    </article>
  );
}
