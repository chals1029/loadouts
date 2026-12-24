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
  onCopyError?: (message: string) => void;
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
  onCopyError,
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
    } else {
      onCopyError?.('Could not copy Gunsmith code. Please copy manually.');
    }
  }

  async function handleCopyUid() {
    if (!loadout.creatorUid) return;
    const ok = await copyTextWithFallback(loadout.creatorUid);
    if (ok) {
      setUidCopied(true);
      onCopyUid?.(loadout.creatorUid, loadout.creatorName);
      window.setTimeout(() => setUidCopied(false), 1800);
    } else {
      onCopyError?.('Could not copy CODM UID. Please copy manually.');
    }
  }

  function handleInspect() {
    if (onInspectLoadout) {
      onInspectLoadout(loadout);
      return;
    }
    const targetUrl = loadout.imageUrl || displayImage;
    if (targetUrl && onInspectImage) {
      const heading = subtitle ? `${loadout.weaponName} / ${subtitle}` : loadout.weaponName;
      onInspectImage(targetUrl, heading);
    }
  }

  const displayImage = spotlight
    ? loadout.imageUrl || loadout.thumbnailUrl
    : loadout.thumbnailUrl || loadout.imageUrl;
  const canInspect = Boolean(displayImage && (onInspectLoadout || onInspectImage));

  const CopyIcon = copied ? Check : Copy;

  const mediaBadgeBase =
    'font-mono-num inline-flex min-h-6 items-center gap-1 rounded-md border border-white/20 bg-[#09090B] px-2 text-[10px] font-semibold tracking-wider text-[#FAFAFA] uppercase';

  const mobileBadges = (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {tier && (
        <span className="font-mono-num inline-flex min-h-6 items-center rounded-md bg-[#09090B] px-2 text-[10px] font-bold tracking-wider text-white uppercase dark:bg-[#FAFAFA] dark:text-[#09090B]">
          {TIER_LABELS[tier]}
        </span>
      )}
      <span
        title={modeMeta.label}
        className="font-mono-num inline-flex min-h-6 items-center gap-1 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-1.5 text-[10px] font-semibold text-[#09090B] uppercase dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA]"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={modeMeta.icon} alt="" className="h-3.5 w-auto object-contain" />
        {loadout.mode}
      </span>
      {mpSubMeta && (
        <span
          title={mpSubMeta.label}
          className="font-mono-num inline-flex min-h-6 items-center gap-1 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-1.5 text-[10px] font-semibold text-[#09090B] uppercase dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA]"
        >
          <span className="inline-flex shrink-0 items-center justify-center rounded bg-[#18181B] px-1 py-0.5 dark:bg-transparent dark:p-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={mpSubMeta.icon} alt="" className="h-3 w-auto object-contain" />
          </span>
          {mpSubMeta.shortLabel.replaceAll(' / ', '/')}
        </span>
      )}
      {loadout.isFeaturedMeta && (
        <span className="font-mono-num inline-flex min-h-6 items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-1.5 text-[10px] font-bold text-amber-800 uppercase dark:border-amber-500/40 dark:bg-amber-950/60 dark:text-amber-300">
          <Star className="size-3 fill-current" />
          Featured
        </span>
      )}
    </div>
  );

  const likeButtonOnMedia = (
    <button
      type="button"
      onClick={() => onUpvote(loadout.id)}
      aria-label={likeLabel}
      aria-pressed={upvoted}
      disabled={likeDisabled}
      className={`btn-tactile media-well-focus inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold tabular-nums disabled:opacity-60 ${
        upvoted
          ? 'border-[#FFFFFF] bg-[#FFFFFF] text-[#09090B]'
          : 'border-white/25 bg-[#09090B] text-[#FAFAFA] hover:border-white/55'
      }`}
    >
      <ThumbsUp className={`size-3.5 ${upvoted ? 'fill-current' : ''}`} />
      <span>{loadout.upvotes}</span>
    </button>
  );

  const likeButtonSurface = (
    <button
      type="button"
      onClick={() => onUpvote(loadout.id)}
      aria-label={likeLabel}
      aria-pressed={upvoted}
      disabled={likeDisabled}
      className={`btn-tactile inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold tabular-nums disabled:opacity-60 ${
        upvoted
          ? 'border-[#09090B] bg-[#09090B] text-[#FFFFFF] dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
          : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] hover:border-[#A1A1AA] hover:bg-[#FAFAFA] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:hover:border-[#52525B]'
      }`}
    >
      <ThumbsUp className={`size-3.5 ${upvoted ? 'fill-current' : ''}`} />
      {spotlight && <span>{upvoted ? 'Liked' : 'Like'}</span>}
      <span>{loadout.upvotes}</span>
    </button>
  );

  return (
    <article
      className={`card-interactive min-w-0 overflow-hidden rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] dark:border-[#27272A] dark:bg-[#111114] ${
        spotlight
          ? 'grid lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]'
          : 'flex h-full flex-col'
      }`}
    >
      {!spotlight && (
        <div className="flex items-center justify-between gap-2 border-b border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-2 dark:border-[#27272A] dark:bg-[#18181B] sm:hidden">
          {mobileBadges}
          <span className="font-mono-num shrink-0 text-[10px] font-semibold text-[#52525B] uppercase dark:text-[#A1A1AA]">
            {loadout.weaponClass}
          </span>
        </div>
      )}

      {/* Unobstructed Full-Color 20:9 Armory Media Well (#09090B in both modes) */}
      <div
        className={`relative flex min-w-0 flex-col justify-center bg-[#09090B] ${
          spotlight
            ? 'border-b border-[#E4E4E7] dark:border-[#27272A] lg:border-r lg:border-b-0'
            : 'border-b border-[#E4E4E7] dark:border-[#27272A]'
        }`}
      >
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
                  className="media-well-focus group absolute inset-0 cursor-zoom-in focus-visible:-outline-offset-4"
                >
                  <span className="absolute right-2.5 bottom-2.5 inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-white/25 bg-[#09090B] px-2.5 text-xs font-semibold text-[#FAFAFA] transition-transform duration-150 ease-out group-hover:-translate-y-0.5 motion-reduce:transform-none sm:right-3.5 sm:bottom-3.5">
                    <Expand className="size-3.5" />
                    Inspect
                  </span>
                </button>
              )}
            </>
          ) : (
            <div className="absolute inset-0 flex items-center justify-center text-xs text-[#A1A1AA]">
              No Gunsmith screenshot
            </div>
          )}

          <div
            className={`pointer-events-none absolute inset-x-2.5 top-2.5 items-start justify-between gap-2 sm:inset-x-3.5 sm:top-3.5 ${
              spotlight ? 'flex' : 'hidden sm:flex'
            }`}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {spotlight && (
                <span className="font-mono-num inline-flex min-h-6 items-center rounded-md border border-[#FFFFFF] bg-[#FFFFFF] px-2 text-[10px] font-bold tracking-wider text-[#09090B] uppercase">
                  #1 Trending
                </span>
              )}
              {tier && <span className={mediaBadgeBase}>{TIER_LABELS[tier]}</span>}
              <span title={modeMeta.label} className={mediaBadgeBase}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={modeMeta.icon} alt="" className="h-3.5 w-auto object-contain" />
                {loadout.mode}
              </span>
              {mpSubMeta && (
                <span title={mpSubMeta.label} className={mediaBadgeBase}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={mpSubMeta.icon} alt="" className="h-3.5 w-auto object-contain" />
                  {mpSubMeta.shortLabel}
                </span>
              )}
              {loadout.isFeaturedMeta && (
                <span className="font-mono-num inline-flex min-h-6 items-center gap-1 rounded-md border border-amber-400/50 bg-[#09090B] px-2 text-[10px] font-bold tracking-wider text-amber-300 uppercase">
                  <Star className="size-3 fill-current" />
                  Featured
                </span>
              )}
            </div>
            {!spotlight && <div className="pointer-events-auto">{likeButtonOnMedia}</div>}
          </div>
        </div>
      </div>

      {/* Editorial Card Details */}
      <div
        className={`flex min-w-0 flex-1 flex-col gap-3 p-4 sm:p-5 ${
          spotlight ? 'spotlight-details lg:p-6' : ''
        }`}
      >
        <div className="loadout-title flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h2
              className={`font-display wrap-anywhere font-bold leading-none tracking-tight text-[#09090B] dark:text-[#FAFAFA] ${
                spotlight ? 'text-3xl uppercase sm:text-4xl' : 'text-[1.4rem] sm:text-2xl'
              }`}
            >
              {loadout.weaponName}
            </h2>
            {subtitle && (
              <p className="mt-1 wrap-anywhere text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] sm:mt-1.5 sm:text-sm">
                {subtitle}
              </p>
            )}
          </div>

          {!spotlight &&
            (loadout.gunsmithCode ? (
              <button
                type="button"
                onClick={handleCopy}
                title={loadout.gunsmithCode}
                className={`btn-tactile hidden min-h-11 min-w-0 max-w-full items-center gap-2 rounded-lg border px-3 text-xs font-semibold sm:inline-flex ${
                  copied
                    ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                    : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] hover:border-[#A1A1AA] hover:bg-[#F4F4F5] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:hover:border-[#52525B]'
                }`}
              >
                <CopyIcon className="size-3.5 shrink-0" />
                <span className="shrink-0">{copied ? 'Copied' : 'Copy Code'}</span>
                <span
                  className={`font-mono-num max-w-30 truncate border-l pl-2 text-[11px] ${
                    copied
                      ? 'border-white/25 text-white/90 dark:border-black/20 dark:text-[#09090B]/80'
                      : 'border-[#E4E4E7] text-[#52525B] dark:border-[#27272A] dark:text-[#A1A1AA]'
                  }`}
                >
                  {loadout.gunsmithCode}
                </span>
              </button>
            ) : (
              <span className="hidden text-xs text-[#71717A] dark:text-[#A1A1AA] sm:inline">
                No share code attached
              </span>
            ))}
        </div>

        {/* Thumb-sized primary actions on mobile (< sm) */}
        {!spotlight && (
          <div className="flex items-center gap-2 sm:hidden">
            {loadout.gunsmithCode ? (
              <button
                type="button"
                onClick={handleCopy}
                title={loadout.gunsmithCode}
                className="btn-tactile flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg bg-[#09090B] px-3.5 text-xs font-semibold text-white hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]"
              >
                <span className="inline-flex shrink-0 items-center gap-1.5">
                  <CopyIcon className="size-3.5 shrink-0" />
                  <span>{copied ? 'Copied' : 'Copy Code'}</span>
                </span>
                <span className="font-mono-num min-w-0 truncate border-l border-white/25 pl-2 text-[11px] font-medium text-white/85 dark:border-black/20 dark:text-[#09090B]/75">
                  {loadout.gunsmithCode}
                </span>
              </button>
            ) : (
              <div className="flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3.5 text-xs text-[#52525B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]">
                No share code
              </div>
            )}

            {likeButtonSurface}
          </div>
        )}

        {/* Creator Profile Row */}
        <div className="loadout-creator flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            className="max-w-full truncate rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1 text-[11px] font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]"
            title={loadout.creatorName}
          >
            {loadout.creatorName}
          </span>
          {loadout.creatorUid && (
            <button
              type="button"
              onClick={() => void handleCopyUid()}
              title={`Copy CODM UID: ${loadout.creatorUid}`}
              className={`btn-tactile font-mono-num inline-flex min-h-8 max-w-full items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium sm:min-h-0 ${
                uidCopied
                  ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                  : 'border-[#E4E4E7] bg-[#FFFFFF] text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:border-[#52525B] dark:hover:text-[#FAFAFA]'
              }`}
            >
              {uidCopied ? (
                <>
                  <Check className="h-3 w-3 shrink-0" />
                  <span>UID Copied</span>
                </>
              ) : (
                <>
                  <Hash className="h-3 w-3 shrink-0" />
                  <span className="truncate">UID {loadout.creatorUid}</span>
                  <Copy className="h-2.5 w-2.5 shrink-0 opacity-75" />
                </>
              )}
            </button>
          )}

          {loadout.tiktokHandle && (
            <a
              href={`https://www.tiktok.com/@${encodeURIComponent(loadout.tiktokHandle)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-tactile inline-flex min-h-8 max-w-full items-center gap-1 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-2 py-1 text-[11px] font-medium text-[#09090B] hover:border-[#A1A1AA] hover:bg-[#FAFAFA] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:hover:border-[#52525B] sm:min-h-0"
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
              className="btn-tactile inline-flex min-h-8 max-w-full items-center gap-1 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-2 py-1 text-[11px] font-medium text-[#09090B] hover:border-[#A1A1AA] hover:bg-[#FAFAFA] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:hover:border-[#52525B] sm:min-h-0"
            >
              <InstagramGlyph className="h-2.5 w-2.5 shrink-0" />
              <span className="truncate">@{loadout.instagramHandle}</span>
            </a>
          )}
        </div>

        {/* 5 Gunsmith Attachments Matrix */}
        {loadout.attachments.length > 0 ? (
          <ol aria-label="Gunsmith attachments" className="loadout-attachments grid grid-cols-2 gap-1.5">
            {loadout.attachments.slice(0, 5).map((att, idx, arr) => {
              const spanMobileFull = arr.length % 2 === 1 && idx === arr.length - 1;
              return (
                <li
                  key={`${att.slot}-${idx}`}
                  className={`flex min-w-0 flex-col justify-center rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1.5 leading-snug dark:border-[#27272A] dark:bg-[#18181B] sm:flex-row sm:items-baseline sm:justify-start sm:gap-1.5 sm:px-2 sm:text-[11px] ${
                    spanMobileFull ? 'col-span-2 sm:col-span-1' : ''
                  }`}
                >
                  <span className="font-mono-num hidden shrink-0 text-[10px] font-medium text-[#71717A] dark:text-[#A1A1AA] sm:inline">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="font-mono-num text-[9px] font-semibold tracking-wider text-[#52525B] uppercase dark:text-[#A1A1AA] sm:hidden">
                    {att.slot}
                  </span>
                  <span className="truncate text-[11px] font-semibold text-[#09090B] dark:text-[#FAFAFA] sm:hidden">
                    {att.name}
                  </span>
                  <span className="hidden min-w-0 wrap-anywhere sm:inline">
                    <span className="text-[#52525B] dark:text-[#A1A1AA]">{att.slot}</span>
                    <span className="text-[#71717A] dark:text-[#A1A1AA]"> / </span>
                    <span className="font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                      {att.name}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="loadout-attachments text-xs text-[#52525B] dark:text-[#A1A1AA]">
            {displayImage ? 'Attachments shown in the screenshot.' : 'No attachments listed.'}
          </p>
        )}

        {/* 6 Tabular Weapon Stats */}
        <div className="loadout-stats @container" aria-label="Weapon stats">
          <dl className="grid grid-cols-3 gap-1.5 sm:gap-2 @min-[26rem]:grid-cols-6">
            {STAT_META.map(({ key, label, short }) => {
              const stat = loadout.stats?.[key] ?? { value: 50, delta: 0 };
              const value = Math.max(0, Math.min(130, Math.round(stat.value)));
              const barWidth = (value / Math.max(115, value)) * 100;

              return (
                <div
                  key={key}
                  className="relative min-w-0 overflow-hidden rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-1.5 dark:border-[#27272A] dark:bg-[#18181B] sm:px-1.5"
                >
                  <dt
                    className="font-mono-num text-[9px] font-semibold tracking-wide text-[#52525B] dark:text-[#A1A1AA]"
                    title={label}
                  >
                    <span aria-hidden="true">{short}</span>
                    <span className="sr-only">{label}</span>
                  </dt>
                  <dd className="flex flex-wrap items-baseline gap-x-1 pb-0.5 tabular-nums">
                    <span className="text-sm leading-none font-bold text-[#09090B] dark:text-[#FAFAFA]">
                      {value}
                    </span>
                    {stat.delta !== 0 && (
                      <span
                        className={`text-[10px] leading-none font-bold ${
                          stat.delta > 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {stat.delta > 0 ? `+${stat.delta}` : stat.delta}
                      </span>
                    )}
                  </dd>
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-[#E4E4E7] dark:bg-[#27272A]"
                  >
                    <span
                      className="block h-full bg-[#09090B] dark:bg-[#FAFAFA]"
                      style={{ width: `${barWidth}%` }}
                    />
                  </span>
                </div>
              );
            })}
          </dl>
        </div>

        {/* Spotlight Primary Actions */}
        {spotlight && (
          <div className="spotlight-actions flex flex-wrap items-center gap-2">
            {loadout.gunsmithCode ? (
              <button
                type="button"
                onClick={handleCopy}
                className="btn-tactile inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#09090B] px-4 text-sm font-semibold text-white hover:bg-[#27272A] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]"
              >
                <CopyIcon className="size-4" />
                <span>{copied ? 'Copied' : 'Copy Gunsmith Code'}</span>
              </button>
            ) : (
              <span className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                No share code attached
              </span>
            )}
            {likeButtonSurface}
          </div>
        )}

        {/* Footer Metadata & Report Control */}
        <footer className="mt-auto flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[#E4E4E7] pt-2 dark:border-[#27272A]">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
            <span className="rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-0.5 font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
              {loadout.playstyle}
            </span>
            <span className="font-mono-num hidden sm:inline">{loadout.weaponClass}</span>
            <time dateTime={loadout.createdAt} suppressHydrationWarning>
              {relativeTime(loadout.createdAt)}
            </time>
          </div>

          {confirmingReport && !reported ? (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmingReport(false);
                  onReport(loadout.id);
                }}
                className="btn-tactile min-h-11 rounded-lg border border-rose-300 bg-rose-50 px-3 text-xs font-semibold text-rose-800 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-950/60 dark:text-rose-300"
              >
                Report?
              </button>
              <button
                type="button"
                onClick={() => setConfirmingReport(false)}
                aria-label="Cancel report"
                className="btn-tactile inline-flex size-11 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA]"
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
              className={`btn-tactile inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ${
                reported
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#09090B] dark:text-[#A1A1AA] dark:hover:bg-[#18181B] dark:hover:text-[#FAFAFA]'
              }`}
            >
              <Flag className="size-3.5" />
              <span>{reported ? 'Reported' : 'Report'}</span>
            </button>
          )}
        </footer>
      </div>
    </article>
  );
}
