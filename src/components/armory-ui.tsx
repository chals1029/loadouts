import { Check, Copy } from 'lucide-react';
import {
  GAME_MODE_META,
  MAX_STAT_VALUE,
  MP_SUB_MODES,
  STAT_META,
  type AttachmentItem,
  type LoadoutRecord,
} from '@/lib/types';

export function TikTokGlyph({ className = 'size-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
    </svg>
  );
}

export function InstagramGlyph({ className = 'size-3.5' }: { className?: string }) {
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

/* The authentic CODM icons are white and silver, so they always sit in a dark well. */
export function ModeIcon({ src, className = 'h-3.5' }: { src: string; className?: string }) {
  return (
    <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-sm bg-well px-1 ring-1 ring-white/15">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className={`${className} w-auto object-contain`} />
    </span>
  );
}

export function ModeTag({ loadout }: { loadout: Pick<LoadoutRecord, 'mode' | 'mpSubMode'> }) {
  const mode = GAME_MODE_META[loadout.mode];
  const sub =
    loadout.mode === 'MP' ? MP_SUB_MODES.find((m) => m.value === loadout.mpSubMode) : undefined;
  return (
    <span
      title={sub ? `${mode.label}: ${sub.label}` : mode.label}
      className="inline-flex shrink-0 items-center gap-3 font-semibold text-ink"
    >
      <span className="inline-flex items-center gap-1.5">
        <ModeIcon src={mode.icon} className="h-4" />
        {mode.shortLabel}
      </span>
      {sub && (
        <span className="inline-flex items-center gap-1.5">
          <ModeIcon src={sub.icon} />
          {sub.shortLabel.replaceAll(' / ', '/')}
        </span>
      )}
    </span>
  );
}

export function TierBadge() {
  return (
    <span className="notch font-display inline-flex h-7 shrink-0 items-center bg-gold pr-3.5 pl-2.5 text-sm font-bold whitespace-nowrap text-[#09090B]">
      S Meta
    </span>
  );
}

/* Attachment slots drawn like the in-game bench: slot bar on top, fitted part underneath. */
export function SlotGrid({
  attachments,
  className = '',
}: {
  attachments: AttachmentItem[];
  className?: string;
}) {
  return (
    <div className={`@container ${className}`}>
      <ol
        aria-label="Gunsmith attachments"
        className="grid grid-cols-1 @min-[30rem]:grid-cols-5 @min-[30rem]:gap-x-2"
      >
        {attachments.slice(0, 5).map((att, idx) => (
          <li
            key={`${att.slot}-${idx}`}
            className="flex min-w-0 items-baseline justify-between gap-3 border-b border-line py-1.5 text-[13px] leading-snug last:border-b-0 @min-[30rem]:block @min-[30rem]:border-0 @min-[30rem]:py-0"
          >
            <span className="shrink-0 text-muted @min-[30rem]:block @min-[30rem]:truncate @min-[30rem]:border-b-2 @min-[30rem]:border-edge @min-[30rem]:bg-raised @min-[30rem]:px-2 @min-[30rem]:py-1 @min-[30rem]:text-xs">
              {att.slot}
            </span>
            <span className="min-w-0 text-right font-semibold wrap-anywhere text-ink @min-[30rem]:block @min-[30rem]:px-2 @min-[30rem]:pt-1.5 @min-[30rem]:text-left">
              {att.name}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* `panel` mirrors the two-column in-game stat panel; `strip` is the compact feed row. */
export function StatList({
  stats,
  variant = 'strip',
}: {
  stats: LoadoutRecord['stats'];
  variant?: 'strip' | 'panel';
}) {
  const panel = variant === 'panel';
  return (
    <dl
      aria-label="Weapon stats"
      className={panel ? 'grid grid-cols-2 gap-x-6 gap-y-3' : 'grid grid-cols-6 gap-x-2 sm:gap-x-4'}
    >
      {STAT_META.map(({ key, label, short }) => {
        const stat = stats?.[key] ?? { value: 50, delta: 0 };
        const value = Math.max(0, Math.min(MAX_STAT_VALUE, Math.round(stat.value)));
        return (
          <div
            key={key}
            className={
              panel ? 'grid min-w-0 grid-cols-[1fr_auto] items-baseline gap-x-2 gap-y-1' : 'min-w-0'
            }
          >
            <dt className={panel ? 'text-[13px] text-muted' : 'text-xs text-muted'} title={label}>
              {panel ? (
                label
              ) : (
                <>
                  <span aria-hidden="true">{short}</span>
                  <span className="sr-only">{label}</span>
                </>
              )}
            </dt>
            <dd className="font-display flex items-baseline gap-1 leading-tight font-semibold tabular-nums">
              <span className={panel ? 'text-lg text-ink' : 'text-base text-ink'}>{value}</span>
              {stat.delta !== 0 && (
                <span className={`text-xs ${stat.delta > 0 ? 'text-good' : 'text-bad'}`}>
                  {stat.delta > 0 ? `+${stat.delta}` : stat.delta}
                </span>
              )}
            </dd>
            <dd
              aria-hidden="true"
              className={`h-0.5 bg-line ${panel ? 'col-span-2' : 'mt-1'}`}
            >
              <span
                className="block h-full bg-ink"
                style={{ width: `${(value / MAX_STAT_VALUE) * 100}%` }}
              />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function hasCreatorLinks(loadout: LoadoutRecord): boolean {
  return Boolean(loadout.creatorUid || loadout.tiktokHandle || loadout.instagramHandle);
}

const creatorLink =
  'btn-tactile inline-flex min-h-11 min-w-11 max-w-full items-center gap-1.5 text-[13px] font-medium text-muted hover:text-ink';

/* Creator UID copy plus social profiles. Renders nothing for creators who shared neither. */
export function CreatorLinks({
  loadout,
  uidCopied,
  onCopyUid,
}: {
  loadout: LoadoutRecord;
  uidCopied: boolean;
  onCopyUid: () => void;
}) {
  if (!hasCreatorLinks(loadout)) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4">
      {loadout.creatorUid && (
        <button
          type="button"
          onClick={onCopyUid}
          aria-label={`Copy CODM UID ${loadout.creatorUid}`}
          className={creatorLink}
        >
          {uidCopied ? (
            <Check className="size-3.5 shrink-0 text-good" aria-hidden="true" />
          ) : (
            <Copy className="size-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="font-mono-num truncate text-xs">
            {uidCopied ? 'UID Copied' : `UID ${loadout.creatorUid}`}
          </span>
        </button>
      )}
      {loadout.tiktokHandle && (
        <a
          href={`https://www.tiktok.com/@${encodeURIComponent(loadout.tiktokHandle)}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${loadout.creatorName} on TikTok, @${loadout.tiktokHandle}`}
          className={creatorLink}
        >
          <TikTokGlyph className="size-3.5 shrink-0" />
          <span className="truncate">@{loadout.tiktokHandle}</span>
        </a>
      )}
      {loadout.instagramHandle && (
        <a
          href={`https://www.instagram.com/${encodeURIComponent(loadout.instagramHandle)}/`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${loadout.creatorName} on Instagram, @${loadout.instagramHandle}`}
          className={creatorLink}
        >
          <InstagramGlyph className="size-3.5 shrink-0" />
          <span className="truncate">@{loadout.instagramHandle}</span>
        </a>
      )}
    </div>
  );
}
