'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Hash,
  ImagePlus,
  Info,
  Loader2,
  ScanLine,
  ShieldBan,
  User,
  X,
} from 'lucide-react';
import { compressGunsmithImage, type CompressedUploadImages } from '@/lib/image-compress';
import {
  InstagramGlyph,
  ModeIcon,
  SlotGrid,
  StatList,
  TikTokGlyph,
} from './armory-ui';
import { trapTabKey } from './focusTrap';
import { lockBodyScroll } from './scrollLock';
import {
  formatLoadoutSubtitle,
  GAME_MODE_META,
  MP_SUB_MODES,
  type GameMode,
  type LoadoutRecord,
  type MpSubMode,
  type VisionScanResult,
} from '@/lib/types';

interface UploadLoadoutModalProps {
  open: boolean;
  visionConfigured: boolean;
  onClose: () => void;
  onCreated: (loadout: LoadoutRecord) => void;
}

const fieldLabel = 'mb-1.5 block text-sm font-semibold text-ink';
const fieldIcon =
  'pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted';
const fieldInput =
  'min-h-11 w-full rounded border border-line bg-canvas pr-3 pl-10 text-base text-ink placeholder:text-muted focus-visible:-outline-offset-1! sm:text-sm';
const quietBtn =
  'btn-tactile inline-flex min-h-11 items-center justify-center gap-2 rounded border border-line px-3 text-sm font-semibold text-ink hover:border-edge hover:bg-raised disabled:opacity-60';

function formatKb(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, '').trim();
}

function formatBannedUntil(iso: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(parsed);
  } catch {
    return parsed.toLocaleString();
  }
}

/* API validation messages write ranges with a dash. The UI spells them out. */
function readServerError(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim()
    ? value.trim().replace(/\u2013/g, ' to ')
    : fallback;
}

export function UploadLoadoutModal({
  open,
  visionConfigured,
  onClose,
  onCreated,
}: UploadLoadoutModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const scanSeqRef = useRef<number>(0);
  const imageSeqRef = useRef<number>(0);

  const mpDropdownRef = useRef<HTMLDivElement>(null);
  const mpTriggerRef = useRef<HTMLButtonElement>(null);
  const mpOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [mode, setMode] = useState<GameMode>('MP');
  const [pickedSubMode, setPickedSubMode] = useState<MpSubMode>('snd');
  const [scannedSubMode, setScannedSubMode] = useState<MpSubMode | null>(null);
  const [mpDropdownOpen, setMpDropdownOpen] = useState<boolean>(false);
  const [mpActiveIndex, setMpActiveIndex] = useState<number>(1);
  const [autoScanOptIn, setAutoScanOptIn] = useState<boolean>(false);

  const [creatorName, setCreatorName] = useState<string>('');
  const [creatorUid, setCreatorUid] = useState<string>('');
  const [tiktokHandle, setTiktokHandle] = useState<string>('');
  const [instagramHandle, setInstagramHandle] = useState<string>('');

  const [compressed, setCompressed] = useState<CompressedUploadImages | null>(null);
  const [extracted, setExtracted] = useState<VisionScanResult | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanBanner, setScanBanner] = useState<{
    tone: 'success' | 'info' | 'warn' | 'error';
    text: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [banNotice, setBanNotice] = useState<{
    reason: string;
    bannedUntil: string | null;
  } | null>(null);

  // A scanned mode belongs to its screenshot, so clearing the scan restores the user's own pick
  const mpSubMode = scannedSubMode ?? pickedSubMode;
  const selectedMpSubMode =
    MP_SUB_MODES.find((item) => item.value === mpSubMode) ?? MP_SUB_MODES[1];

  const abortScanRequest = useCallback(() => {
    scanSeqRef.current += 1;
    if (scanAbortRef.current) {
      scanAbortRef.current.abort();
      scanAbortRef.current = null;
    }
  }, []);

  const cancelPendingScan = useCallback(() => {
    abortScanRequest();
    setScanning(false);
  }, [abortScanRequest]);

  // Drops any compression or scan still running for an earlier screenshot
  const cancelPendingImage = useCallback(() => {
    imageSeqRef.current += 1;
    setCompressing(false);
    cancelPendingScan();
  }, [cancelPendingScan]);

  const handleClose = useCallback(() => {
    if (submitting) return;
    setMpDropdownOpen(false);
    cancelPendingImage();
    onClose();
  }, [submitting, cancelPendingImage, onClose]);

  useEffect(() => {
    if (!open) {
      abortScanRequest();
    }
    return () => {
      abortScanRequest();
    };
  }, [open, abortScanRequest]);

  // Outside-click handler for custom MP Mode dropdown
  useEffect(() => {
    if (!mpDropdownOpen) return;
    function onPointerDown(e: MouseEvent) {
      if (mpDropdownRef.current && !mpDropdownRef.current.contains(e.target as Node)) {
        setMpDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [mpDropdownOpen]);

  // Focus active option when MP Mode dropdown opens
  useEffect(() => {
    if (!mpDropdownOpen) return;
    const rafId = window.requestAnimationFrame(() => {
      mpOptionRefs.current[mpActiveIndex]?.focus();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [mpDropdownOpen, mpActiveIndex]);

  // Focus the dialog on open and restore focus on close
  useEffect(() => {
    if (!open) return;

    const releaseScrollLock = lockBodyScroll();
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();

    return () => {
      releaseScrollLock();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open]);

  // Trap Tab inside the dialog. Escape closes the dropdown first, then the modal
  useEffect(() => {
    if (!open) return;

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (mpDropdownOpen) {
          setMpDropdownOpen(false);
          mpTriggerRef.current?.focus();
        } else {
          handleClose();
        }
      } else if (dialogRef.current) {
        trapTabKey(e, dialogRef.current);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, mpDropdownOpen, handleClose]);

  if (!open) return null;

  function clearExtracted() {
    setExtracted(null);
    setScannedSubMode(null);
  }

  function pickMpSubMode(value: MpSubMode) {
    setPickedSubMode(value);
    setScannedSubMode(null);
  }

  function resetForm() {
    cancelPendingImage();
    setMode('MP');
    pickMpSubMode('snd');
    setMpDropdownOpen(false);
    setCreatorName('');
    setCreatorUid('');
    setTiktokHandle('');
    setInstagramHandle('');
    setCompressed(null);
    clearExtracted();
    setDragActive(false);
    setScanBanner(null);
    setErrorMsg(null);
    setBanNotice(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  function openMpDropdown(targetIndex?: number) {
    const currentIndex = MP_SUB_MODES.findIndex((item) => item.value === mpSubMode);
    setMpActiveIndex(targetIndex ?? (currentIndex >= 0 ? currentIndex : 1));
    setMpDropdownOpen(true);
  }

  function handleMpTriggerKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!mpDropdownOpen) {
        openMpDropdown();
      }
    }
  }

  function handleMpOptionKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setMpActiveIndex((idx + 1) % MP_SUB_MODES.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setMpActiveIndex((idx - 1 + MP_SUB_MODES.length) % MP_SUB_MODES.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setMpActiveIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setMpActiveIndex(MP_SUB_MODES.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pickMpSubMode(MP_SUB_MODES[idx].value);
      setMpDropdownOpen(false);
      mpTriggerRef.current?.focus();
    } else if (e.key === 'Tab') {
      setMpDropdownOpen(false);
    }
  }

  async function runVisionScan(img: CompressedUploadImages) {
    cancelPendingScan();
    const seq = scanSeqRef.current;
    const controller = new AbortController();
    scanAbortRef.current = controller;

    setScanning(true);
    clearExtracted();
    setScanBanner(null);
    setErrorMsg(null);
    setBanNotice(null);

    try {
      const res = await fetch('/api/scan-screenshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: img.visionBase64,
          mimeType: img.visionMimeType,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (controller.signal.aborted || seq !== scanSeqRef.current) return;

      if (res.status === 403 && data?.banned === true) {
        setBanNotice({
          reason: readServerError(
            data.error,
            'NSFW or sexual content detected. This device has been temporarily banned for 3 days.'
          ),
          bannedUntil: typeof data.bannedUntil === 'string' ? data.bannedUntil : null,
        });
        setScanBanner(null);
        setErrorMsg(null);
        return;
      }

      if (!res.ok) {
        setScanBanner({
          tone: 'warn',
          text: readServerError(
            data.error,
            'The scan hit a snag, but your screenshot is attached and ready to publish.'
          ),
        });
        return;
      }

      const scan = data as VisionScanResult;
      if (scan.source === 'gemini-vision') {
        setExtracted(scan);
        if (scan.mode === 'MP' && scan.mpSubMode) {
          setScannedSubMode(scan.mpSubMode);
        }
        setScanBanner({
          tone: 'success',
          text: `Read ${scan.weaponName || 'your loadout'} with ${scan.confidence} confidence: ${scan.attachments.length} of 5 attachments and 6 stats.`,
        });
      } else {
        setScanBanner({
          tone: 'info',
          text:
            scan.warning ||
            'Screenshot attached and ready to publish.',
        });
      }
    } catch (err) {
      if (controller.signal.aborted || seq !== scanSeqRef.current) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setScanBanner({
        tone: 'warn',
        text:
          err instanceof Error
            ? `${err.message} Your screenshot is still attached and ready to publish.`
            : 'The scan failed, but your screenshot is ready to publish.',
      });
    } finally {
      if (scanAbortRef.current === controller) {
        scanAbortRef.current = null;
      }
      if (scanAbortRef.current === null) {
        setScanning(false);
      }
    }
  }

  async function handleFilePicked(file: File | null | undefined) {
    if (!file) return;
    cancelPendingImage();
    const imageSeq = imageSeqRef.current;
    setErrorMsg(null);
    setScanBanner(null);
    setBanNotice(null);
    clearExtracted();
    setCompressing(true);

    try {
      const img = await compressGunsmithImage(file);
      if (imageSeq !== imageSeqRef.current) return;
      cancelPendingScan();
      clearExtracted();
      setCompressed(img);
      setCompressing(false);

      if (visionConfigured && autoScanOptIn) {
        await runVisionScan(img);
        return;
      }

      setScanBanner({
        tone: 'info',
        text: visionConfigured
          ? 'Screenshot ready. Scan it to fill in the build, or publish it as is.'
          : 'Screenshot ready to publish.',
      });
    } catch (err) {
      if (imageSeq !== imageSeqRef.current) return;
      setCompressing(false);
      setScanBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to process screenshot.',
      });
    }
  }

  function handleRemoveImage() {
    cancelPendingImage();
    setCompressed(null);
    clearExtracted();
    setScanBanner(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setBanNotice(null);

    if (!compressed) {
      setErrorMsg('Please attach a Gunsmith screenshot before publishing.');
      return;
    }

    const cleanedUid = creatorUid.replace(/\s+/g, '').trim();
    if (cleanedUid && !/^\d{6,24}$/.test(cleanedUid)) {
      setErrorMsg('CODM UID must be 6 to 24 digits, or leave it blank.');
      return;
    }

    const cleanedTiktok = normalizeHandle(tiktokHandle);
    const cleanedInstagram = normalizeHandle(instagramHandle);

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        mode,
        mpSubMode: mode === 'MP' ? mpSubMode : null,
        creatorName: creatorName.trim() || 'Anonymous',
        creatorUid: cleanedUid || null,
        tiktokHandle: cleanedTiktok || null,
        instagramHandle: cleanedInstagram || null,
        fullImageDataUrl: compressed.fullDataUrl,
        thumbImageDataUrl: compressed.thumbDataUrl,
      };

      if (extracted && extracted.source === 'gemini-vision') {
        payload.weaponSlug = extracted.weaponSlug ?? '';
        payload.weaponName = extracted.weaponName;
        if (extracted.weaponClass) payload.weaponClass = extracted.weaponClass;
        if (extracted.title?.trim()) payload.title = extracted.title.trim();
        payload.playstyle = extracted.playstyle;
        payload.attachments = extracted.attachments;
        payload.stats = extracted.stats;
      }

      const res = await fetch('/api/loadouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 403 && data?.banned === true) {
        setBanNotice({
          reason: readServerError(
            data.error,
            'NSFW or sexual content detected. This device has been temporarily banned for 3 days.'
          ),
          bannedUntil: typeof data.bannedUntil === 'string' ? data.bannedUntil : null,
        });
        return;
      }
      if (!res.ok) {
        setErrorMsg(readServerError(data.error, 'Could not publish loadout.'));
        return;
      }
      onCreated(data.loadout as LoadoutRecord);
      resetForm();
      onClose();
    } catch {
      setErrorMsg('Network error while uploading loadout.');
    } finally {
      setSubmitting(false);
    }
  }

  const busy = scanning || compressing;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) handleClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="sheet-panel flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-lg border-t border-line bg-surface focus:outline-none sm:rounded-lg sm:border"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line py-2 pr-2 pl-4 sm:pl-6">
          <h2 id="upload-modal-title" className="font-display text-xl font-bold text-ink sm:text-2xl">
            Upload loadout
          </h2>
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            aria-label="Close upload modal"
            className="btn-tactile inline-flex size-11 shrink-0 items-center justify-center rounded text-muted hover:bg-raised hover:text-ink disabled:opacity-40"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="sheet-scroll flex-1 space-y-6 overflow-y-auto p-4 sm:px-6 sm:py-5">
            {/* 1. Screenshot (required) */}
            <section
              aria-label="Gunsmith screenshot"
              className="space-y-3"
              onDragOver={(e) => {
                e.preventDefault();
                if (!busy) setDragActive(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragActive(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                if (busy) return;
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void handleFilePicked(dropped);
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files?.[0];
                  // Reset so picking the same file again still fires a change
                  e.target.value = '';
                  void handleFilePicked(picked);
                }}
              />

              {compressed ? (
                <>
                  <div
                    className={`relative aspect-[20/9] overflow-hidden rounded bg-well outline-2 outline-offset-2 ${
                      dragActive ? 'outline-ink outline-dashed' : 'outline-transparent'
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={compressed.thumbDataUrl}
                      alt="Your Gunsmith screenshot"
                      className="h-full w-full object-contain"
                    />
                    {busy && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden bg-well/80">
                        <div className="scan-beam absolute inset-x-0 top-0 h-10 bg-white/15" />
                        <span className="relative inline-flex items-center gap-2 text-sm font-semibold text-white">
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                          {scanning ? 'Reading attachments and stats...' : 'Compressing...'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <p className="mr-auto text-[13px] text-muted tabular-nums">
                      {formatKb(compressed.compressedBytes)}, down from{' '}
                      {formatKb(compressed.originalBytes)}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => fileInputRef.current?.click()}
                      className={quietBtn}
                    >
                      Change
                    </button>
                    <button type="button" onClick={handleRemoveImage} className={quietBtn}>
                      Remove
                    </button>
                    {visionConfigured && !scanning && (
                      <button
                        type="button"
                        disabled={compressing}
                        onClick={() => void runVisionScan(compressed)}
                        className={quietBtn}
                      >
                        <ScanLine className="size-4" aria-hidden="true" />
                        {extracted ? 'Scan again' : 'Scan with Gemini Vision'}
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div
                  className={`flex min-h-48 flex-col items-center justify-center gap-4 rounded border border-dashed px-4 py-6 text-center sm:aspect-[20/9] ${
                    dragActive ? 'border-ink bg-raised' : 'border-edge bg-canvas'
                  }`}
                >
                  <div>
                    <p className="font-semibold text-ink">
                      <span className="hidden sm:inline">Drop your Gunsmith screenshot here</span>
                      <span className="sm:hidden">Add your Gunsmith screenshot</span>
                    </p>
                    <p className="mt-1 text-[13px] text-pretty text-muted">
                      PNG, JPG or WebP. It stays uncropped and is compressed in your browser.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-tactile inline-flex min-h-11 items-center justify-center gap-2 rounded bg-ink px-4 text-sm font-semibold text-canvas hover:bg-ink/85 disabled:opacity-60"
                  >
                    {compressing ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <ImagePlus className="size-4" aria-hidden="true" />
                    )}
                    {compressing ? 'Compressing...' : 'Select screenshot'}
                  </button>
                </div>
              )}

              {visionConfigured && (
                <label className="flex cursor-pointer items-start gap-3 py-1 has-disabled:cursor-default">
                  <input
                    type="checkbox"
                    checked={autoScanOptIn}
                    disabled={compressing}
                    onChange={(e) => {
                      if (compressing) return;
                      const next = e.target.checked;
                      setAutoScanOptIn(next);
                      if (next && compressed && !extracted && !scanning) {
                        void runVisionScan(compressed);
                      }
                    }}
                    className="mt-0.5 size-5 shrink-0 accent-ink"
                  />
                  <span className="min-w-0 text-sm">
                    <span className="block font-semibold text-ink">
                      Fill in the build with Gemini Vision (Optional)
                    </span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-muted">
                      Sends your screenshot to Google Gemini as soon as you add it, to read the
                      weapon, attachments and stats.
                    </span>
                  </span>
                </label>
              )}

              {scanBanner && (
                <p
                  role={scanBanner.tone === 'error' ? 'alert' : 'status'}
                  className="flex items-start gap-2 text-sm text-ink"
                >
                  {scanBanner.tone === 'success' ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" aria-hidden="true" />
                  ) : scanBanner.tone === 'info' ? (
                    <Info className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden="true" />
                  ) : (
                    <AlertTriangle
                      className={`mt-0.5 size-4 shrink-0 ${
                        scanBanner.tone === 'warn' ? 'text-gold-ink' : 'text-bad'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  {scanBanner.text}
                </p>
              )}

              {extracted && extracted.source === 'gemini-vision' && (
                <div className="space-y-3 rounded border border-line bg-canvas p-3 sm:p-4">
                  <div className="flex flex-wrap items-baseline gap-x-2.5">
                    <span className="font-display text-xl font-bold text-ink">
                      {extracted.weaponName || 'Detected weapon'}
                    </span>
                    {extracted.weaponClass && (
                      <span className="text-[13px] text-muted">{extracted.weaponClass}</span>
                    )}
                    {extracted.title && (
                      <span className="min-w-0 text-sm wrap-anywhere text-muted">
                        {formatLoadoutSubtitle(extracted.weaponName, extracted.title)}
                      </span>
                    )}
                  </div>
                  {extracted.attachments.length > 0 && (
                    <SlotGrid attachments={extracted.attachments} />
                  )}
                  <StatList stats={extracted.stats} />
                </div>
              )}

              <p className="text-[13px] text-pretty text-muted">
                {visionConfigured &&
                  'When you publish, your screenshot is always sent to Google Gemini to check for sexual or NSFW content, even if you skip the optional scan. '}
                Sexual or NSFW content bans your device for 3 days.
              </p>
            </section>

            {/* 2. Mode */}
            <div className="space-y-4">
              <div>
                <span className={fieldLabel}>Game mode</span>
                <div className="grid grid-cols-2 gap-2" role="group" aria-label="Select game mode">
                  {(['MP', 'BR'] as GameMode[]).map((m) => {
                    const active = mode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setMode(m);
                          if (m === 'BR') setMpDropdownOpen(false);
                        }}
                        className={`btn-tactile flex min-h-12 min-w-0 items-center gap-2 rounded border px-2 text-left text-sm font-semibold sm:gap-2.5 sm:px-3 ${
                          active
                            ? 'border-ink bg-ink text-canvas'
                            : 'border-line bg-surface text-ink hover:border-edge hover:bg-raised'
                        }`}
                      >
                        <ModeIcon src={GAME_MODE_META[m].icon} className="h-5" />
                        <span className="min-w-0 leading-tight">{GAME_MODE_META[m].label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {mode === 'MP' && (
                <div ref={mpDropdownRef} className="relative">
                  <span id="upload-mp-submode-label" className={fieldLabel}>
                    MP mode
                  </span>
                  <button
                    ref={mpTriggerRef}
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={mpDropdownOpen}
                    aria-labelledby="upload-mp-submode-label upload-mp-submode-value"
                    aria-controls={mpDropdownOpen ? 'upload-mp-submode-listbox' : undefined}
                    onClick={() => (mpDropdownOpen ? setMpDropdownOpen(false) : openMpDropdown())}
                    onKeyDown={handleMpTriggerKeyDown}
                    className={`btn-tactile flex min-h-12 w-full items-center justify-between gap-3 rounded border bg-surface px-3 text-left text-sm font-semibold text-ink ${
                      mpDropdownOpen ? 'border-ink' : 'border-line hover:border-edge'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <ModeIcon src={selectedMpSubMode.icon} />
                      <span id="upload-mp-submode-value" className="truncate">
                        {selectedMpSubMode.label}
                      </span>
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={`size-4 shrink-0 text-muted ${mpDropdownOpen ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {mpDropdownOpen && (
                    <div
                      id="upload-mp-submode-listbox"
                      role="listbox"
                      aria-labelledby="upload-mp-submode-label"
                      className="absolute inset-x-0 z-40 mt-1.5 rounded border border-edge bg-surface p-1 shadow-xl"
                    >
                      {MP_SUB_MODES.map((option, idx) => {
                        const isSelected = option.value === mpSubMode;
                        return (
                          <button
                            key={option.value}
                            ref={(el) => {
                              mpOptionRefs.current[idx] = el;
                            }}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => {
                              pickMpSubMode(option.value);
                              setMpDropdownOpen(false);
                              mpTriggerRef.current?.focus();
                            }}
                            onKeyDown={(e) => handleMpOptionKeyDown(e, idx)}
                            className={`btn-tactile flex min-h-11 w-full items-center gap-2.5 rounded-sm px-2 text-left text-sm font-semibold focus-visible:-outline-offset-2! ${
                              isSelected ? 'bg-ink text-canvas' : 'text-ink hover:bg-raised'
                            }`}
                          >
                            <span className="flex w-14 shrink-0 justify-start">
                              <ModeIcon src={option.icon} />
                            </span>
                            <span className="min-w-0 flex-1 truncate">{option.label}</span>
                            {isSelected && <Check className="size-4 shrink-0" aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 3. Creator profile */}
            <fieldset>
              <legend className="font-display text-lg font-bold text-ink">Creator profile</legend>
              <p className="mt-0.5 text-[13px] text-muted">
                Shown on your build so players can add or follow you.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <label htmlFor="upload-creator-ign" className={fieldLabel}>
                    Your IGN <span className="font-normal text-muted">(Optional)</span>
                  </label>
                  <div className="relative">
                    <User className={fieldIcon} aria-hidden="true" />
                    <input
                      id="upload-creator-ign"
                      type="text"
                      enterKeyHint="next"
                      value={creatorName}
                      onChange={(e) => setCreatorName(e.target.value)}
                      maxLength={32}
                      placeholder="Anonymous"
                      className={fieldInput}
                    />
                  </div>
                </div>

                <div className="min-w-0">
                  <label htmlFor="upload-creator-uid" className={fieldLabel}>
                    CODM UID <span className="font-normal text-muted">(Optional)</span>
                  </label>
                  <div className="relative">
                    <Hash className={fieldIcon} aria-hidden="true" />
                    <input
                      id="upload-creator-uid"
                      type="text"
                      inputMode="numeric"
                      enterKeyHint="next"
                      value={creatorUid}
                      onChange={(e) => setCreatorUid(e.target.value)}
                      maxLength={24}
                      placeholder="6742891038472910337"
                      className={fieldInput}
                    />
                  </div>
                </div>

                <div className="min-w-0">
                  <label htmlFor="upload-creator-tiktok" className={fieldLabel}>
                    TikTok username <span className="font-normal text-muted">(Optional)</span>
                  </label>
                  <div className="relative">
                    <TikTokGlyph className={fieldIcon} />
                    <input
                      id="upload-creator-tiktok"
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      enterKeyHint="next"
                      value={tiktokHandle}
                      onChange={(e) => setTiktokHandle(e.target.value)}
                      maxLength={100}
                      placeholder="@username"
                      className={fieldInput}
                    />
                  </div>
                </div>

                <div className="min-w-0">
                  <label htmlFor="upload-creator-ig" className={fieldLabel}>
                    Instagram username <span className="font-normal text-muted">(Optional)</span>
                  </label>
                  <div className="relative">
                    <InstagramGlyph className={fieldIcon} />
                    <input
                      id="upload-creator-ig"
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      enterKeyHint="done"
                      value={instagramHandle}
                      onChange={(e) => setInstagramHandle(e.target.value)}
                      maxLength={100}
                      placeholder="@username"
                      className={fieldInput}
                    />
                  </div>
                </div>
              </div>
            </fieldset>
          </div>

          <div className="safe-bottom shrink-0 space-y-3 border-t border-line px-4 pt-3 sm:px-6">
            {banNotice && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded border border-bad p-3 text-sm text-ink"
              >
                <ShieldBan className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="font-semibold">Device temporarily banned</p>
                  <p className="mt-0.5 text-pretty text-muted">{banNotice.reason}</p>
                  {formatBannedUntil(banNotice.bannedUntil) && (
                    <p className="mt-0.5 font-semibold">
                      Ban lifts {formatBannedUntil(banNotice.bannedUntil)}
                    </p>
                  )}
                </div>
              </div>
            )}

            {errorMsg && (
              <p role="alert" className="flex items-start gap-2 text-sm font-medium text-ink">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden="true" />
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleClose}
                disabled={submitting}
                className="btn-tactile min-h-11 rounded px-4 text-sm font-semibold text-muted hover:bg-raised hover:text-ink disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || busy || !compressed}
                className="btn-tactile inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded bg-gold px-5 text-sm font-bold text-[#09090B] hover:bg-[#FBBF24] disabled:bg-raised disabled:text-muted sm:flex-none"
              >
                {(submitting || scanning) && (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                )}
                {submitting ? 'Publishing...' : scanning ? 'Scanning...' : 'Publish loadout'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
