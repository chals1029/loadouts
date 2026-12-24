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
  RefreshCw,
  ScanLine,
  ShieldBan,
  User,
  X,
} from 'lucide-react';
import { compressGunsmithImage, type CompressedUploadImages } from '@/lib/image-compress';
import { lockBodyScroll } from './scrollLock';
import {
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

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null || el.getClientRects().length > 0
  );
}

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

function TikTokGlyph({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
    </svg>
  );
}

function InstagramGlyph({ className = 'h-3.5 w-3.5' }: { className?: string }) {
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

export function UploadLoadoutModal({
  open,
  visionConfigured,
  onClose,
  onCreated,
}: UploadLoadoutModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const scanSeqRef = useRef<number>(0);

  const mpDropdownRef = useRef<HTMLDivElement>(null);
  const mpTriggerRef = useRef<HTMLButtonElement>(null);
  const mpOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [mode, setMode] = useState<GameMode>('MP');
  const [mpSubMode, setMpSubMode] = useState<MpSubMode>('snd');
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

  const handleClose = useCallback(() => {
    if (submitting) return;
    setMpDropdownOpen(false);
    cancelPendingScan();
    onClose();
  }, [submitting, cancelPendingScan, onClose]);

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

  // Focus dialog on open, trap Tab inside dialog, Escape closes dropdown then modal, restore focus on close
  useEffect(() => {
    if (!open) return;

    const releaseScrollLock = lockBodyScroll();
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const rafId = window.requestAnimationFrame(() => {
      dialogRef.current?.focus();
    });

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (mpDropdownOpen) {
          e.preventDefault();
          setMpDropdownOpen(false);
          mpTriggerRef.current?.focus();
          return;
        }
        if (!submitting) {
          e.preventDefault();
          handleClose();
        }
        return;
      }

      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = getFocusableElements(dialogRef.current);
        if (focusables.length === 0) {
          e.preventDefault();
          dialogRef.current.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (
            !active ||
            active === first ||
            !dialogRef.current.contains(active) ||
            active === dialogRef.current
          ) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !dialogRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseScrollLock();
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      const prev = previousFocusRef.current;
      if (prev && prev.isConnected) {
        prev.focus();
      }
      previousFocusRef.current = null;
    };
  }, [open, submitting, mpDropdownOpen, handleClose]);

  if (!open) return null;

  function resetForm() {
    cancelPendingScan();
    setMode('MP');
    setMpSubMode('snd');
    setMpDropdownOpen(false);
    setCreatorName('');
    setCreatorUid('');
    setTiktokHandle('');
    setInstagramHandle('');
    setCompressed(null);
    setExtracted(null);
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
      setMpSubMode(MP_SUB_MODES[idx].value);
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
    setExtracted(null);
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
          reason:
            typeof data.error === 'string' && data.error.trim()
              ? data.error.trim()
              : 'NSFW or sexual content detected. This device has been temporarily banned for 3 days.',
          bannedUntil: typeof data.bannedUntil === 'string' ? data.bannedUntil : null,
        });
        setScanBanner(null);
        setErrorMsg(null);
        return;
      }

      if (!res.ok) {
        setScanBanner({
          tone: 'warn',
          text:
            data.error ||
            'Auto-extraction hit a snag, but your screenshot is attached and ready to publish.',
        });
        return;
      }

      const scan = data as VisionScanResult;
      if (scan.source === 'gemini-vision') {
        setExtracted(scan);
        if (scan.mode === 'MP' && scan.mpSubMode) {
          setMpSubMode(scan.mpSubMode);
        }
        setScanBanner({
          tone: 'success',
          text: `Auto-extracted ${scan.weaponName || 'loadout'} (${scan.attachments.length}/5 attachments + 6 stats, ${scan.confidence} confidence).`,
        });
      } else {
        setScanBanner({
          tone: 'info',
          text:
            scan.warning ||
            'Screenshot attached. Add GEMINI_API_KEY for live auto-extraction.',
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
            : 'Auto-extraction failed, but your screenshot is ready to publish.',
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
    cancelPendingScan();
    setErrorMsg(null);
    setScanBanner(null);
    setBanNotice(null);
    setExtracted(null);
    setCompressing(true);

    try {
      const img = await compressGunsmithImage(file);
      setCompressed(img);
      setCompressing(false);

      if (visionConfigured && autoScanOptIn) {
        await runVisionScan(img);
        return;
      }

      setScanBanner({
        tone: 'info',
        text: visionConfigured
          ? 'Screenshot compressed locally. Click "Scan with Gemini Vision" to auto-extract weapon specs, or publish directly.'
          : 'Screenshot compressed locally and ready to publish.',
      });
    } catch (err) {
      setCompressing(false);
      setScanBanner({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to process screenshot.',
      });
    }
  }

  function handleRemoveImage() {
    cancelPendingScan();
    setCompressed(null);
    setExtracted(null);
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
      setErrorMsg('CODM UID must be 6 to 24 digits (or leave blank).');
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
        payload.gunsmithCode = extracted.gunsmithCode?.trim() ?? '';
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
          reason:
            typeof data.error === 'string' && data.error.trim()
              ? data.error.trim()
              : 'NSFW or sexual content detected. This device has been temporarily banned for 3 days.',
          bannedUntil: typeof data.bannedUntil === 'string' ? data.bannedUntil : null,
        });
        return;
      }
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not publish loadout.');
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 sm:items-center sm:p-5"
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
        className="sheet-panel relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-b-0 border-[#E4E4E7] bg-[#FFFFFF] shadow-2xl focus:outline-none dark:border-[#27272A] dark:bg-[#111114] sm:rounded-2xl sm:border-b"
      >
        <div
          aria-hidden="true"
          className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#D4D4D8] dark:bg-[#3F3F46] sm:hidden"
        />

        <div className="flex items-center justify-between gap-3 border-b border-[#E4E4E7] px-4 py-3.5 dark:border-[#27272A] sm:px-6 sm:py-4">
          <h2
            id="upload-modal-title"
            className="font-display text-lg font-bold tracking-tight text-[#09090B] dark:text-[#FAFAFA] sm:text-2xl"
          >
            Upload CODM Loadout
          </h2>
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            aria-label="Close upload modal"
            className="btn-tactile inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] text-[#52525B] hover:border-[#A1A1AA] hover:text-[#09090B] disabled:opacity-40 dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:text-[#FAFAFA] sm:size-9"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="sheet-scroll flex min-h-0 flex-1 flex-col">
          <div className="sheet-scroll flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
            {/* 1. Gunsmith Screenshot Dropzone (Required) */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!scanning && !compressing) setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                if (scanning || compressing) return;
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void handleFilePicked(dropped);
              }}
              className={`rounded-xl border border-dashed p-4 ${
                dragActive
                  ? 'border-[#09090B] bg-[#F4F4F5] dark:border-[#FAFAFA] dark:bg-[#18181B]'
                  : 'border-[#D4D4D8] bg-[#FAFAFA] hover:border-[#A1A1AA] dark:border-[#3F3F46] dark:bg-[#0D0D10] dark:hover:border-[#52525B]'
              }`}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                    {scanning || compressing ? (
                      <Loader2 className="size-5 animate-spin" />
                    ) : (
                      <ScanLine className="size-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <span className="font-display text-sm font-bold tracking-wide text-[#09090B] uppercase dark:text-[#FAFAFA]">
                      Gunsmith Screenshot
                    </span>
                    <p className="mt-0.5 text-pretty text-xs text-[#52525B] dark:text-[#A1A1AA]">
                      Compressed to full-frame WebP in your browser before upload.
                    </p>
                    <p className="mt-1 text-pretty text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                      Sexual/NSFW content is auto-screened and triggers an automatic 3-day device ban.
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleFilePicked(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    disabled={compressing}
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-tactile inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-[#09090B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#27272A] disabled:opacity-50 dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7] sm:min-h-10 sm:w-auto"
                  >
                    <ImagePlus className="h-4 w-4" />
                    <span>{compressed ? 'Change Screenshot' : 'Select Screenshot'}</span>
                  </button>
                </div>
              </div>

              {/* Opt-in Gemini Vision Scanning Toggle & Privacy Disclosure */}
              {visionConfigured && (
                <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-2.5 dark:border-[#27272A] dark:bg-[#111114]">
                  <input
                    type="checkbox"
                    checked={autoScanOptIn}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAutoScanOptIn(next);
                      if (next && compressed && !extracted && !scanning) {
                        void runVisionScan(compressed);
                      }
                    }}
                    className="mt-0.5 size-4 shrink-0 rounded border-[#D4D4D8] accent-[#09090B] dark:border-[#3F3F46] dark:accent-[#FAFAFA]"
                  />
                  <span className="min-w-0 text-xs">
                    <span className="block font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                      Auto-extract specs with Gemini Vision (Optional)
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-[#52525B] dark:text-[#A1A1AA]">
                      Sends your screenshot to Google Gemini to extract weapon name, Gunsmith code, attachments, and stats.
                    </span>
                  </span>
                </label>
              )}

              {/* 20:9 Uncropped WebP Preview + Read-Only Auto-Extracted Summary */}
              {compressed && (
                <div className="mt-3.5 space-y-2.5">
                  <div className="relative aspect-[20/9] overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#09090B] dark:border-[#27272A]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={compressed.thumbDataUrl}
                      alt="Full-frame WebP Gunsmith preview"
                      className="h-full w-full object-contain"
                    />
                    {scanning && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#09090B]/80">
                        <div className="scan-beam absolute inset-x-0 top-0 h-10 bg-white/20" />
                        <span className="font-mono-num relative z-10 inline-flex items-center gap-2 rounded-lg border border-white/30 bg-[#09090B] px-3 py-1.5 text-xs font-semibold text-white">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Extracting Gunsmith specs...
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Compact Telemetry & Actions Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="font-mono-num flex flex-wrap items-center gap-2 text-[#52525B] dark:text-[#A1A1AA]">
                      <span className="rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-1.5 py-0.5 font-semibold text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                        WEBP {formatKb(compressed.compressedBytes)}
                      </span>
                      <span>from {formatKb(compressed.originalBytes)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {visionConfigured && !scanning && (
                        <button
                          type="button"
                          onClick={() => void runVisionScan(compressed)}
                          className="btn-tactile inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#09090B] bg-[#09090B] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#27272A] dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7]"
                        >
                          {extracted ? (
                            <>
                              <RefreshCw className="h-3 w-3" />
                              <span>Re-scan</span>
                            </>
                          ) : (
                            <>
                              <ScanLine className="h-3 w-3" />
                              <span>Scan with Gemini Vision</span>
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleRemoveImage}
                        className="btn-tactile inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#52525B] hover:border-rose-300 hover:text-rose-700 dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA] dark:hover:border-rose-500/40 dark:hover:text-rose-400"
                      >
                        <X className="h-3 w-3" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>

                  {/* Compact Read-Only Auto-Extracted Preview Summary */}
                  {extracted && extracted.source === 'gemini-vision' && (
                    <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-3 dark:border-[#27272A] dark:bg-[#111114]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="font-display truncate text-sm font-bold tracking-wide text-[#09090B] uppercase dark:text-[#FAFAFA]">
                            {extracted.weaponName || 'Detected Weapon'}
                          </span>
                          {extracted.weaponClass && (
                            <span className="font-mono-num rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] font-semibold text-[#09090B] uppercase dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                              {extracted.weaponClass}
                            </span>
                          )}
                          {extracted.title && (
                            <span className="truncate text-xs text-[#52525B] dark:text-[#A1A1AA]">
                              / {extracted.title}
                            </span>
                          )}
                        </div>
                        <span className="font-mono-num rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] font-semibold text-[#52525B] uppercase dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#A1A1AA]">
                          {extracted.confidence} confidence
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {extracted.gunsmithCode && (
                          <span className="font-mono-num rounded-md bg-[#09090B] px-2 py-0.5 text-[11px] font-semibold text-white dark:bg-[#FAFAFA] dark:text-[#09090B]">
                            {extracted.gunsmithCode}
                          </span>
                        )}
                        <span className="font-mono-num rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-0.5 text-[10px] font-medium text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                          {extracted.attachments.length}/5 Attachments
                        </span>
                        <span className="font-mono-num rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-0.5 text-[10px] font-medium text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]">
                          6 Stats Ready
                        </span>
                      </div>

                      {extracted.attachments.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5 border-t border-[#E4E4E7] pt-2 dark:border-[#27272A]">
                          {extracted.attachments.slice(0, 5).map((att, idx) => (
                            <span
                              key={`${att.slot}-${idx}`}
                              className="inline-flex max-w-full items-center gap-1 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-0.5 text-[10px] text-[#09090B] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA]"
                            >
                              <span className="font-mono-num shrink-0 text-[#52525B] uppercase dark:text-[#A1A1AA]">
                                {att.slot}:
                              </span>
                              <span className="truncate font-semibold">{att.name}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {scanBanner && (
                <div
                  className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
                    scanBanner.tone === 'success'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-200'
                      : scanBanner.tone === 'info'
                        ? 'border-[#E4E4E7] bg-[#FFFFFF] text-[#09090B] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#FAFAFA]'
                        : scanBanner.tone === 'warn'
                          ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200'
                          : 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-950/50 dark:text-rose-200'
                  }`}
                >
                  {scanBanner.tone === 'success' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                  ) : scanBanner.tone === 'info' ? (
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#52525B] dark:text-[#A1A1AA]" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <span>{scanBanner.text}</span>
                </div>
              )}
            </div>

            {/* 2. CODM Game Mode Cards + Custom MP Mode Dropdown */}
            <div className="space-y-3">
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                  Game Mode
                </span>
                <div className="grid grid-cols-2 gap-2.5" role="group" aria-label="Select game mode">
                  {(['MP', 'BR'] as GameMode[]).map((m) => {
                    const meta = GAME_MODE_META[m];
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
                        className={`btn-tactile flex min-h-14 min-w-0 items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left ${
                          active
                            ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                            : 'border-[#E4E4E7] bg-[#FAFAFA] text-[#09090B] hover:border-[#A1A1AA] dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:hover:border-[#52525B]'
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={meta.icon}
                          alt=""
                          className="h-7 w-auto shrink-0 object-contain"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-display truncate text-sm font-bold tracking-wide uppercase">
                            {meta.label}
                          </div>
                          <div
                            className={`font-mono-num text-[10px] font-semibold tracking-wider uppercase ${
                              active
                                ? 'text-white/80 dark:text-[#09090B]/75'
                                : 'text-[#52525B] dark:text-[#A1A1AA]'
                            }`}
                          >
                            {meta.shortLabel} Loadout
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {mode === 'MP' && (
                <div ref={mpDropdownRef} className="relative">
                  <span
                    id="upload-mp-submode-label"
                    className="mb-1.5 block text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]"
                  >
                    MP Mode
                  </span>
                  <button
                    ref={mpTriggerRef}
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={mpDropdownOpen}
                    aria-labelledby="upload-mp-submode-label"
                    aria-controls="upload-mp-submode-listbox"
                    onClick={() => (mpDropdownOpen ? setMpDropdownOpen(false) : openMpDropdown())}
                    onKeyDown={handleMpTriggerKeyDown}
                    className={`btn-tactile flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border bg-[#FFFFFF] px-3.5 py-2 text-left text-[#09090B] dark:bg-[#18181B] dark:text-[#FAFAFA] ${
                      mpDropdownOpen
                        ? 'border-[#09090B] dark:border-[#FAFAFA]'
                        : 'border-[#E4E4E7] hover:border-[#A1A1AA] dark:border-[#27272A] dark:hover:border-[#52525B]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="inline-flex shrink-0 items-center justify-center rounded bg-[#18181B] px-1.5 py-1 dark:bg-transparent dark:p-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={selectedMpSubMode.icon}
                          alt=""
                          className="h-3.5 w-auto shrink-0 object-contain"
                        />
                      </span>
                      <span className="truncate text-sm font-medium">
                        {selectedMpSubMode.label}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="font-mono-num hidden rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-1.5 py-0.5 text-[10px] font-semibold text-[#52525B] dark:border-[#27272A] dark:bg-[#111114] dark:text-[#A1A1AA] sm:inline">
                        {selectedMpSubMode.shortLabel}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 text-[#52525B] transition-transform duration-150 dark:text-[#A1A1AA] ${
                          mpDropdownOpen ? 'rotate-180 text-[#09090B] dark:text-[#FAFAFA]' : ''
                        }`}
                      />
                    </span>
                  </button>

                  {mpDropdownOpen && (
                    <div
                      id="upload-mp-submode-listbox"
                      role="listbox"
                      aria-labelledby="upload-mp-submode-label"
                      className="absolute right-0 left-0 z-40 mt-1.5 space-y-1 overflow-hidden rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-1.5 shadow-xl dark:border-[#27272A] dark:bg-[#111114]"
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
                              setMpSubMode(option.value);
                              setMpDropdownOpen(false);
                              mpTriggerRef.current?.focus();
                            }}
                            onKeyDown={(e) => handleMpOptionKeyDown(e, idx)}
                            className={`btn-tactile flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left ${
                              isSelected
                                ? 'border-[#09090B] bg-[#09090B] text-white dark:border-[#FAFAFA] dark:bg-[#FAFAFA] dark:text-[#09090B]'
                                : 'border-transparent bg-transparent text-[#09090B] hover:bg-[#F4F4F5] dark:text-[#FAFAFA] dark:hover:bg-[#18181B]'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span
                                className={`inline-flex shrink-0 items-center justify-center rounded px-1.5 py-1 ${
                                  isSelected
                                    ? 'bg-transparent p-0 dark:bg-[#18181B] dark:px-1.5 dark:py-1'
                                    : 'bg-[#18181B] dark:bg-transparent dark:p-0'
                                }`}
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={option.icon}
                                  alt=""
                                  className="h-3.5 w-auto shrink-0 object-contain"
                                />
                              </span>
                              <span className="min-w-0">
                                <span className="block truncate text-xs font-semibold sm:text-sm">
                                  {option.label}
                                </span>
                                <span
                                  className={`font-mono-num text-[10px] ${
                                    isSelected
                                      ? 'text-white/80 dark:text-[#09090B]/75'
                                      : 'text-[#52525B] dark:text-[#A1A1AA]'
                                  }`}
                                >
                                  {option.shortLabel}
                                </span>
                              </span>
                            </span>
                            {isSelected && <Check className="h-4 w-4 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 3. Creator Profile (Optional 2x2 Grid) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-mono-num text-xs font-semibold tracking-wider text-[#09090B] uppercase dark:text-[#FAFAFA]">
                  Creator Profile
                </span>
                <span className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                  All fields optional
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor="upload-creator-ign"
                    className="mb-1.5 block text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]"
                  >
                    Your IGN
                    <span className="ml-1.5 font-normal text-[#52525B] dark:text-[#A1A1AA]">
                      (Optional)
                    </span>
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#52525B] dark:text-[#A1A1AA]" />
                    <input
                      id="upload-creator-ign"
                      type="text"
                      enterKeyHint="next"
                      value={creatorName}
                      onChange={(e) => setCreatorName(e.target.value)}
                      maxLength={32}
                      placeholder="Anonymous"
                      className="min-h-11 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] py-2 pr-3 pl-9 text-base text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:outline-none dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:placeholder:text-[#A1A1AA] dark:focus:border-[#FAFAFA] sm:min-h-10 sm:text-sm"
                    />
                  </div>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="upload-creator-uid"
                    className="mb-1.5 block text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]"
                  >
                    CODM UID
                    <span className="ml-1.5 font-normal text-[#52525B] dark:text-[#A1A1AA]">
                      (Optional)
                    </span>
                  </label>
                  <div className="relative">
                    <Hash className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#52525B] dark:text-[#A1A1AA]" />
                    <input
                      id="upload-creator-uid"
                      type="text"
                      inputMode="numeric"
                      enterKeyHint="next"
                      value={creatorUid}
                      onChange={(e) => setCreatorUid(e.target.value)}
                      maxLength={24}
                      placeholder="e.g. 6742891038472910337"
                      className="font-mono-num min-h-11 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] py-2 pr-3 pl-9 text-base text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:outline-none dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:placeholder:text-[#A1A1AA] dark:focus:border-[#FAFAFA] sm:min-h-10 sm:text-xs"
                    />
                  </div>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="upload-creator-tiktok"
                    className="mb-1.5 block text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]"
                  >
                    TikTok Username
                    <span className="ml-1.5 font-normal text-[#52525B] dark:text-[#A1A1AA]">
                      (Optional)
                    </span>
                  </label>
                  <div className="relative">
                    <TikTokGlyph className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#52525B] dark:text-[#A1A1AA]" />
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
                      className="min-h-11 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] py-2 pr-3 pl-9 text-base text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:outline-none dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:placeholder:text-[#A1A1AA] dark:focus:border-[#FAFAFA] sm:min-h-10 sm:text-sm"
                    />
                  </div>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="upload-creator-ig"
                    className="mb-1.5 block text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]"
                  >
                    Instagram (IG)
                    <span className="ml-1.5 font-normal text-[#52525B] dark:text-[#A1A1AA]">
                      (Optional)
                    </span>
                  </label>
                  <div className="relative">
                    <InstagramGlyph className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#52525B] dark:text-[#A1A1AA]" />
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
                      className="min-h-11 w-full rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] py-2 pr-3 pl-9 text-base text-[#09090B] placeholder:text-[#71717A] focus:border-[#09090B] focus:outline-none dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:placeholder:text-[#A1A1AA] dark:focus:border-[#FAFAFA] sm:min-h-10 sm:text-sm"
                    />
                  </div>
                </div>
              </div>
            </div>

            {banNotice && (
              <div
                role="alert"
                className="rounded-xl border border-rose-300 bg-rose-50 p-3.5 dark:border-rose-500/45 dark:bg-rose-950/50"
              >
                <div className="flex items-start gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-rose-300 bg-white text-rose-700 dark:border-rose-500/45 dark:bg-rose-950 dark:text-rose-300">
                    <ShieldBan className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="font-display text-xs font-bold tracking-wider text-rose-900 uppercase dark:text-rose-200">
                      Device Temporarily Banned
                    </div>
                    <p className="text-pretty text-xs leading-relaxed text-rose-800 dark:text-rose-100">
                      {banNotice.reason}
                    </p>
                    {formatBannedUntil(banNotice.bannedUntil) && (
                      <div className="font-mono-num inline-flex items-center rounded-md border border-rose-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-800 dark:border-rose-500/40 dark:bg-[#09090B] dark:text-rose-200">
                        Ban lifts: {formatBannedUntil(banNotice.bannedUntil)}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-500/45 dark:bg-rose-950/50 dark:text-rose-200"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>

          {/* Sticky Submit Footer */}
          <div className="safe-sheet-bottom flex shrink-0 items-center justify-end gap-2.5 border-t border-[#E4E4E7] bg-[#FAFAFA] px-4 pt-3 dark:border-[#27272A] dark:bg-[#0D0D10] sm:px-6 sm:pb-4">
            <button
              type="button"
              onClick={handleClose}
              disabled={submitting}
              className="btn-tactile min-h-11 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#09090B] hover:border-[#A1A1AA] disabled:opacity-40 dark:border-[#27272A] dark:bg-[#18181B] dark:text-[#FAFAFA] dark:hover:border-[#52525B] sm:min-h-10"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || scanning || compressing || !compressed}
              className="btn-tactile font-display inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-[#09090B] px-5 py-2 text-sm font-bold tracking-wide text-white hover:bg-[#27272A] disabled:opacity-50 dark:bg-[#FAFAFA] dark:text-[#09090B] dark:hover:bg-[#E4E4E7] sm:min-h-10 sm:flex-none"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Publishing...</span>
                </>
              ) : scanning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Scanning...</span>
                </>
              ) : (
                'Publish Loadout'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
