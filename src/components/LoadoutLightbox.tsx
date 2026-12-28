'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { formatLoadoutSubtitle, type LoadoutRecord, type MetaTier } from '@/lib/types';
import { CreatorLinks, ModeTag, SlotGrid, StatList, TierBadge } from './armory-ui';
import { trapTabKey } from './focusTrap';
import { lockBodyScroll } from './scrollLock';
import { copyTextWithFallback } from './WarzoneLoadoutCard';

interface LoadoutLightboxProps {
  loadout: LoadoutRecord;
  metaTier: MetaTier | null;
  /* Must be referentially stable: it drives the focus and scroll lock effect. */
  onClose: () => void;
  onCopyUid: (creatorName: string) => void;
  onCopyError: (message: string) => void;
}

export function LoadoutLightbox({
  loadout,
  metaTier,
  onClose,
  onCopyUid,
  onCopyError,
}: LoadoutLightboxProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [uidCopied, setUidCopied] = useState(false);
  const imageUrl = loadout.imageUrl || loadout.thumbnailUrl;
  const subtitle = formatLoadoutSubtitle(loadout.weaponName, loadout.title);

  useEffect(() => {
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const releaseScrollLock = lockBodyScroll();
    dialogRef.current?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (dialogRef.current) {
        trapTabKey(e, dialogRef.current);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseScrollLock();
      window.removeEventListener('keydown', onKeyDown);
      if (trigger?.isConnected) trigger.focus();
    };
  }, [onClose]);

  async function handleCopyUid() {
    if (!loadout.creatorUid) return;
    if (await copyTextWithFallback(loadout.creatorUid)) {
      setUidCopied(true);
      onCopyUid(loadout.creatorName);
      window.setTimeout(() => setUidCopied(false), 1800);
    } else {
      onCopyError('Could not copy CODM UID. Please copy manually.');
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="lightbox-title"
      tabIndex={-1}
      className="modal-panel fixed inset-0 z-50 flex h-dvh flex-col bg-surface focus:outline-none"
    >
      <div className="safe-header shrink-0 border-b border-line">
        <div className="flex items-center gap-3 py-2 pr-2 pl-4 sm:pr-4 sm:pl-6">
          <div className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
            <h2
              id="lightbox-title"
              className="font-display truncate text-2xl leading-tight font-bold text-ink"
            >
              {loadout.weaponName}
            </h2>
            <p className="truncate text-sm text-muted">
              {subtitle && <span className="font-medium text-ink">{subtitle} </span>}
              by {loadout.creatorName}
            </p>
          </div>
          {metaTier === 'S' && <TierBadge />}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close build"
            className="btn-tactile inline-flex size-11 shrink-0 items-center justify-center rounded text-ink hover:bg-raised"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="sheet-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="bg-well">
          {imageUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={imageUrl}
              alt={`${loadout.weaponName} Gunsmith screenshot, full size`}
              className="mx-auto aspect-[20/9] max-h-[max(16rem,calc(100dvh-17rem))] w-full object-contain"
            />
          ) : (
            <p className="px-4 py-10 text-center text-sm text-[#A1A1AA]">
              This build was shared without a screenshot.
            </p>
          )}
        </div>

        <div className="safe-bottom mx-auto grid max-w-7xl gap-6 px-4 pt-5 sm:px-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] lg:gap-10">
          <div className="min-w-0 space-y-3">
            {loadout.attachments.length > 0 ? (
              <SlotGrid attachments={loadout.attachments} />
            ) : (
              <p className="text-sm text-muted">Attachments shown in the screenshot.</p>
            )}
            <div className="flex flex-wrap items-center gap-x-4 text-[13px] text-muted">
              <span className="inline-flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
                <ModeTag loadout={loadout} />
                <span>{loadout.weaponClass}</span>
                <span>{loadout.playstyle}</span>
              </span>
              <CreatorLinks
                loadout={loadout}
                uidCopied={uidCopied}
                onCopyUid={() => void handleCopyUid()}
              />
            </div>
          </div>
          <StatList stats={loadout.stats} variant="panel" />
        </div>
      </div>
    </div>
  );
}
