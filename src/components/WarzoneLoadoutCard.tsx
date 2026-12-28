'use client';

import { useState } from 'react';
import { Expand, Flag, ThumbsUp, X } from 'lucide-react';
import { formatLoadoutSubtitle, type LoadoutRecord, type MetaTier } from '@/lib/types';
import {
  CreatorLinks,
  hasCreatorLinks,
  ModeTag,
  SlotGrid,
  StatList,
  TierBadge,
} from './armory-ui';

interface WarzoneLoadoutCardProps {
  loadout: LoadoutRecord;
  spotlight?: boolean;
  metaTier: MetaTier | null;
  upvoted: boolean;
  likeDisabled?: boolean;
  reported: boolean;
  onUpvote: (id: string) => void;
  onReport: (id: string) => void;
  onCopyUid?: (uid: string, creatorName: string) => void;
  onCopyError?: (message: string) => void;
  onInspectLoadout: (loadout: LoadoutRecord) => void;
}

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
  onCopyUid,
  onCopyError,
  onInspectLoadout,
}: WarzoneLoadoutCardProps) {
  const [uidCopied, setUidCopied] = useState(false);
  const [confirmingReport, setConfirmingReport] = useState(false);

  const subtitle = formatLoadoutSubtitle(loadout.weaponName, loadout.title);
  const displayImage = spotlight
    ? loadout.imageUrl || loadout.thumbnailUrl
    : loadout.thumbnailUrl || loadout.imageUrl;
  const hasAttachments = loadout.attachments.length > 0;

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

  const identity = (
    <div className="min-w-0">
      <div className="flex min-h-7 items-start justify-between gap-3">
        <h2
          className={`font-display min-w-0 leading-none font-bold wrap-anywhere text-ink ${
            spotlight ? 'text-5xl xl:text-6xl' : 'text-[1.625rem]'
          }`}
        >
          {loadout.weaponName}
        </h2>
        {metaTier === 'S' && <TierBadge />}
      </div>
      <p className={`mt-1.5 wrap-anywhere text-muted ${spotlight ? 'text-base' : 'text-sm'}`}>
        {subtitle && <span className="font-medium text-ink">{subtitle} </span>}
        by {loadout.creatorName}
      </p>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-muted">
        <ModeTag loadout={loadout} />
        <span>{loadout.weaponClass}</span>
        <span>{loadout.playstyle}</span>
        <time dateTime={loadout.createdAt} suppressHydrationWarning>
          {relativeTime(loadout.createdAt)}
        </time>
      </div>
    </div>
  );

  const media = displayImage ? (
    <button
      type="button"
      onClick={() => onInspectLoadout(loadout)}
      aria-label={`Open ${loadout.weaponName} screenshot full screen`}
      className="relative block aspect-[20/9] w-full cursor-zoom-in bg-well focus-visible:outline-white! focus-visible:-outline-offset-4!"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={displayImage}
        alt={`${loadout.weaponName} Gunsmith screenshot`}
        className="absolute inset-0 h-full w-full object-contain"
        loading={spotlight ? 'eager' : 'lazy'}
      />
    </button>
  ) : (
    /* No screenshot: the well shows the bench itself so the build stays readable */
    <div className="dark armory-grid flex flex-col justify-center gap-4 bg-well px-4 py-5 sm:aspect-[20/9]">
      {hasAttachments && <SlotGrid attachments={loadout.attachments} />}
      <p className="text-center text-[13px] text-muted">No screenshot attached</p>
    </div>
  );

  const actions = (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => onInspectLoadout(loadout)}
        className="btn-tactile inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded bg-ink px-4 text-sm font-semibold whitespace-nowrap text-canvas hover:bg-ink/85 sm:flex-none"
      >
        <Expand className="size-4 shrink-0" aria-hidden="true" />
        Inspect Build
      </button>
      <button
        type="button"
        onClick={() => onUpvote(loadout.id)}
        aria-label={`${upvoted ? 'Unlike' : 'Like'} ${loadout.weaponName} loadout, ${loadout.upvotes} likes`}
        aria-pressed={upvoted}
        disabled={likeDisabled}
        className={`btn-tactile inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded border px-3 text-sm font-semibold tabular-nums disabled:opacity-60 ${
          upvoted
            ? 'border-ink bg-raised text-ink'
            : 'border-line text-ink hover:border-edge hover:bg-raised'
        }`}
      >
        <ThumbsUp className={`size-4 ${upvoted ? 'fill-current' : ''}`} aria-hidden="true" />
        {loadout.upvotes}
      </button>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        {confirmingReport && !reported ? (
          <>
            <button
              type="button"
              onClick={() => {
                setConfirmingReport(false);
                onReport(loadout.id);
              }}
              className="btn-tactile min-h-11 rounded border border-bad px-3 text-[13px] font-semibold text-bad hover:bg-raised"
            >
              Report?
            </button>
            <button
              type="button"
              onClick={() => setConfirmingReport(false)}
              aria-label="Cancel report"
              className="btn-tactile inline-flex size-11 items-center justify-center rounded text-muted hover:bg-raised hover:text-ink"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingReport(true)}
            disabled={reported}
            aria-label={reported ? 'Reported for review' : `Report ${loadout.weaponName} loadout`}
            className={`btn-tactile inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded px-2.5 text-[13px] font-medium ${
              reported ? 'text-bad' : 'text-muted hover:bg-raised hover:text-ink'
            }`}
          >
            <Flag className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">{reported ? 'Reported' : 'Report'}</span>
          </button>
        )}
      </div>
    </div>
  );

  const creatorLinks = (
    <CreatorLinks
      loadout={loadout}
      uidCopied={uidCopied}
      onCopyUid={() => void handleCopyUid()}
    />
  );

  if (spotlight) {
    return (
      <article className="grid min-w-0 overflow-hidden rounded-md border border-line bg-surface lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col border-line max-lg:border-b lg:border-r">
          <div className="flex flex-1 flex-col justify-center bg-well">{media}</div>
          {displayImage && hasAttachments && (
            <SlotGrid attachments={loadout.attachments} className="p-4" />
          )}
        </div>
        <div className="flex min-w-0 flex-col justify-between gap-6 p-5 xl:p-6">
          <div>
            <p className="font-display mb-4 text-base font-bold text-gold-ink">#1 Trending</p>
            {identity}
            {creatorLinks}
          </div>
          <StatList stats={loadout.stats} variant="panel" />
          {actions}
        </div>
      </article>
    );
  }

  return (
    <article className="card-interactive flex h-full min-w-0 flex-col overflow-hidden rounded-md border border-line bg-surface">
      <div className="p-4">{identity}</div>
      {media}
      <div className="flex flex-1 flex-col gap-4 p-4">
        {displayImage &&
          (hasAttachments ? (
            <SlotGrid attachments={loadout.attachments} />
          ) : (
            <p className="text-[13px] text-muted">Attachments shown in the screenshot.</p>
          ))}
        <StatList stats={loadout.stats} />
        <div className="mt-auto space-y-1">
          {hasCreatorLinks(loadout) && creatorLinks}
          {actions}
        </div>
      </div>
    </article>
  );
}
