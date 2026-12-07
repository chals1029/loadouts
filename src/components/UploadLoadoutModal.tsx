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
            'Screenshot attached — add GEMINI_API_KEY for live auto-extraction.',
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

      if (visionConfigured) {
        await runVisionScan(img);
        return;
      }

      setScanBanner({
        tone: 'info',
        text: 'Screenshot attached — add GEMINI_API_KEY for live auto-extraction.',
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
      setErrorMsg('CODM UID must be 6–24 digits (or leave blank).');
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/82 backdrop-blur-xl sm:items-center sm:p-5"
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
        className="sheet-panel glass-modal relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border-b-0 focus:outline-none sm:rounded-[1.5rem] sm:border-b"
      >
        <div aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-white/25 sm:hidden" />
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-6 sm:py-4">
          <h2 id="upload-modal-title" className="font-display text-lg font-bold tracking-tight sm:text-2xl">
            Upload CODM Loadout
          </h2>
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            aria-label="Close upload modal"
            className="btn-tactical glass-pill inline-flex size-10 shrink-0 items-center justify-center rounded-full text-[#A3A3AD] hover:text-[#FAFAFA] disabled:opacity-40 sm:size-9"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="sheet-scroll flex min-h-0 flex-1 flex-col">
          <div className="sheet-scroll flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5">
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
            className={`glass-recess rounded-2xl border-dashed p-3.5 sm:p-4 ${
              dragActive
                ? 'border-white bg-white/[0.07]'
                : 'border-white/40 hover:border-white/60'
            }`}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/35 bg-white/12 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]">
                  {scanning || compressing ? (
                    <Loader2 className="size-5 animate-spin" />
                  ) : (
                    <ScanLine className="size-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <span className="font-display text-sm font-bold tracking-wide text-[#FAFAFA] uppercase">Gunsmith Screenshot</span>
                  <p className="mt-1 text-pretty text-xs text-[#A3A3AD]">
                    {visionConfigured ? 'Drop a screenshot to extract the weapon, code, attachments and stats.' : 'Drop a Gunsmith screenshot to start your build.'}
                  </p>
                  <p className="mt-1 text-pretty text-[11px] text-[#8E8E98]">
                    Sexual/NSFW content is auto-detected and triggers an automatic 3-day device ban.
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
                  className="btn-tactical inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full glass-primary px-4 py-2.5 text-xs font-bold disabled:opacity-50 sm:min-h-10 sm:w-auto sm:font-semibold"
                >
                  <ImagePlus className="h-4 w-4" />
                  {compressed ? 'Change Screenshot' : 'Select Screenshot'}
                </button>
              </div>
            </div>

            {/* 20:9 Uncropped WebP Preview + Read-Only Auto-Extracted Summary */}
            {compressed && (
              <div className="mt-3.5 space-y-2.5">
                <div className="relative aspect-[20/9] overflow-hidden rounded-xl border border-white/14 bg-black">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={compressed.thumbDataUrl}
                    alt="Full-frame WebP Gunsmith preview"
                    className="h-full w-full object-contain"
                  />
                  {scanning && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-[2px]">
                      <div className="scan-beam absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-transparent via-white/35 to-transparent" />
                      <span className="font-mono-num relative z-10 inline-flex items-center gap-2 rounded-xl border border-white/45 bg-black/80 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Extracting Gunsmith specs...
                      </span>
                    </div>
                  )}
                </div>

                {/* Compact Telemetry & Actions Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="font-mono-num flex flex-wrap items-center gap-2 text-[#A3A3AD]">
                    <span className="rounded-md border border-white/30 bg-white/10 px-1.5 py-0.5 font-semibold text-white">
                      WEBP {formatKb(compressed.compressedBytes)}
                    </span>
                    <span>from {formatKb(compressed.originalBytes)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {visionConfigured && !scanning && (
                      <button
                        type="button"
                        onClick={() => void runVisionScan(compressed)}
                        className="btn-tactical glass-pill inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#E4E4E7] hover:border-white/45"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Re-scan
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleRemoveImage}
                      className="btn-tactical glass-pill inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#A3A3AD] hover:border-[#F87171]/45 hover:text-[#F87171]"
                    >
                      <X className="h-3 w-3" />
                      Remove
                    </button>
                  </div>
                </div>

                {/* Compact Read-Only Auto-Extracted Preview Summary */}
                {extracted && extracted.source === 'gemini-vision' && (
                  <div className="rounded-xl border border-white/24 bg-black/75 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="font-display truncate text-sm font-bold tracking-wide text-[#FAFAFA] uppercase">
                          {extracted.weaponName || 'Detected Weapon'}
                        </span>
                        {extracted.weaponClass && (
                          <span className="font-mono-num rounded-md border border-white/14 bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold text-[#FAFAFA] uppercase">
                            {extracted.weaponClass}
                          </span>
                        )}
                        {extracted.title && (
                          <span className="truncate text-xs text-[#A3A3AD]">
                            — {extracted.title}
                          </span>
                        )}
                      </div>
                      <span className="font-mono-num rounded-md border border-white/25 bg-white/[0.07] px-1.5 py-0.5 text-[10px] font-semibold text-[#E4E4E7] uppercase">
                        {extracted.confidence} confidence
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {extracted.gunsmithCode && (
                        <span className="font-mono-num rounded-md border border-white/35 bg-white/12 px-2 py-0.5 text-[11px] font-semibold text-white">
                          {extracted.gunsmithCode}
                        </span>
                      )}
                      <span className="font-mono-num rounded-md border border-white/12 bg-white/[0.05] px-2 py-0.5 text-[10px] font-medium text-[#FAFAFA]">
                        {extracted.attachments.length}/5 Attachments
                      </span>
                      <span className="font-mono-num rounded-md border border-white/12 bg-white/[0.05] px-2 py-0.5 text-[10px] font-medium text-[#FAFAFA]">
                        6 Stats Ready
                      </span>
                    </div>

                    {extracted.attachments.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 border-t border-white/[0.08] pt-2">
                        {extracted.attachments.slice(0, 5).map((att, idx) => (
                          <span
                            key={`${att.slot}-${idx}`}
                            className="inline-flex max-w-full items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-[#FAFAFA]"
                          >
                            <span className="font-mono-num shrink-0 text-[#A3A3AD] uppercase">
                              {att.slot}:
                            </span>
                            <span className="truncate font-medium">{att.name}</span>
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
                className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                  scanBanner.tone === 'success'
                    ? 'border-white/35 bg-white/[0.05] text-white'
                    : scanBanner.tone === 'info'
                      ? 'border-white/16 bg-white/[0.05] text-[#FAFAFA]'
                      : scanBanner.tone === 'warn'
                        ? 'border-[#F5A623]/35 bg-[#F5A623]/12 text-[#F5A623]'
                        : 'border-[#F87171]/35 bg-[#F87171]/12 text-[#F87171]'
                }`}
              >
                {scanBanner.tone === 'success' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                ) : scanBanner.tone === 'info' ? (
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#E4E4E7]" />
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
              <span className="mb-1.5 block text-xs font-semibold text-[#FAFAFA]">Game Mode</span>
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
                      className={`btn-tactical flex min-h-14 min-w-0 items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left ${
                        active
                          ? m === 'MP'
                            ? 'border-white/40 bg-white/[0.07] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] border-t-[#38BDF8]/55'
                            : 'border-white/40 bg-white/[0.07] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] border-t-[#F5A623]/50'
                          : 'glass-recess text-[#A3A3AD] hover:border-white/25 hover:text-[#FAFAFA]'
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={meta.icon}
                        alt=""
                        className="h-7 w-auto shrink-0 object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-display truncate text-sm font-bold tracking-wide text-[#FAFAFA] uppercase">
                          {meta.label}
                        </div>
                        <div
                          className={`font-mono-num text-[10px] font-semibold tracking-wider uppercase ${
                            active ? 'text-[#E4E4E7]' : 'text-[#8E8E98]'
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
                  className="mb-1.5 block text-xs font-semibold text-[#FAFAFA]"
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
                  className={`btn-tactical glass-input flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left ${
                    mpDropdownOpen ? 'border-white/45' : 'hover:border-white/25'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={selectedMpSubMode.icon}
                      alt=""
                      className="h-4 w-auto shrink-0 object-contain"
                    />
                    <span className="truncate text-sm font-medium text-[#FAFAFA]">
                      {selectedMpSubMode.label}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="font-mono-num hidden rounded-md border border-white/20 bg-white/[0.07] px-1.5 py-0.5 text-[10px] font-semibold text-[#E4E4E7] sm:inline">
                      {selectedMpSubMode.shortLabel}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-[#A3A3AD] transition-transform duration-150 ${
                        mpDropdownOpen ? 'rotate-180 text-[#FAFAFA]' : ''
                      }`}
                    />
                  </span>
                </button>

                {mpDropdownOpen && (
                  <div
                    id="upload-mp-submode-listbox"
                    role="listbox"
                    aria-labelledby="upload-mp-submode-label"
                    className="absolute right-0 left-0 z-40 mt-1.5 space-y-1 overflow-hidden rounded-xl border border-white/18 bg-[#08080b]/96 p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_24px_60px_rgba(0,0,0,0.95)] backdrop-blur-2xl"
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
                          className={`btn-tactical flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left ${
                            isSelected
                              ? 'border-white/40 bg-white/12 text-[#FAFAFA]'
                              : 'border-transparent bg-transparent text-[#A3A3AD] hover:border-white/12 hover:bg-white/[0.06] hover:text-[#FAFAFA]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={option.icon}
                              alt=""
                              className="h-4 w-auto shrink-0 object-contain"
                            />
                            <span className="min-w-0">
                              <span className="block truncate text-xs font-semibold text-[#FAFAFA] sm:text-sm">
                                {option.label}
                              </span>
                              <span className="font-mono-num text-[10px] text-[#A3A3AD]">
                                {option.shortLabel}
                              </span>
                            </span>
                          </span>
                          {isSelected && <Check className="h-4 w-4 shrink-0 text-[#E4E4E7]" />}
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
              <span className="font-mono-num text-xs font-semibold tracking-wider text-[#FAFAFA] uppercase">
                Creator Profile
              </span>
              <span className="text-[11px] text-[#A3A3AD]">All fields optional</span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label
                  htmlFor="upload-creator-ign"
                  className="mb-1.5 block text-xs font-semibold text-[#FAFAFA]"
                >
                  Your IGN
                  <span className="ml-1.5 font-normal text-white/45">(Optional)</span>
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#A3A3AD]" />
                  <input
                    id="upload-creator-ign"
                    type="text"
                    enterKeyHint="next"
                    value={creatorName}
                    onChange={(e) => setCreatorName(e.target.value)}
                    maxLength={32}
                    placeholder="Anonymous"
                    className="glass-input min-h-11 w-full rounded-xl py-2 pr-3 pl-9 text-base placeholder:text-[#8E8E98] focus:outline-none sm:min-h-10 sm:text-sm"
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="upload-creator-uid"
                  className="mb-1.5 block text-xs font-semibold text-[#FAFAFA]"
                >
                  CODM UID
                  <span className="ml-1.5 font-normal text-white/45">(Optional)</span>
                </label>
                <div className="relative">
                  <Hash className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#A3A3AD]" />
                  <input
                    id="upload-creator-uid"
                    type="text"
                    inputMode="numeric"
                    enterKeyHint="next"
                    value={creatorUid}
                    onChange={(e) => setCreatorUid(e.target.value)}
                    maxLength={24}
                    placeholder="e.g. 6742891038472910337"
                    className="font-mono-num glass-input min-h-11 w-full rounded-xl py-2 pr-3 pl-9 text-base placeholder:text-[#8E8E98] focus:outline-none sm:min-h-10 sm:text-xs"
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="upload-creator-tiktok"
                  className="mb-1.5 block text-xs font-semibold text-[#FAFAFA]"
                >
                  TikTok Username
                  <span className="ml-1.5 font-normal text-white/45">(Optional)</span>
                </label>
                <div className="relative">
                  <TikTokGlyph className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#A3A3AD]" />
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
                    className="glass-input min-h-11 w-full rounded-xl py-2 pr-3 pl-9 text-base placeholder:text-[#8E8E98] focus:outline-none sm:min-h-10 sm:text-sm"
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="upload-creator-ig"
                  className="mb-1.5 block text-xs font-semibold text-[#FAFAFA]"
                >
                  Instagram (IG)
                  <span className="ml-1.5 font-normal text-white/45">(Optional)</span>
                </label>
                <div className="relative">
                  <InstagramGlyph className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#A3A3AD]" />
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
                    className="glass-input min-h-11 w-full rounded-xl py-2 pr-3 pl-9 text-base placeholder:text-[#8E8E98] focus:outline-none sm:min-h-10 sm:text-sm"
                  />
                </div>
              </div>
            </div>
          </div>

          {banNotice && (
            <div
              role="alert"
              className="rounded-2xl border border-[#F87171]/55 bg-[#F87171]/14 p-3.5 shadow-[inset_0_1px_0_rgba(248,113,113,0.3),0_16px_36px_rgba(0,0,0,0.65)] backdrop-blur-xl"
            >
              <div className="flex items-start gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-[#F87171]/45 bg-[#F87171]/20 text-[#F87171]">
                  <ShieldBan className="size-4" />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-display text-xs font-bold tracking-wider text-[#FCA5A5] uppercase">
                    Device Temporarily Banned
                  </div>
                  <p className="text-pretty text-xs leading-relaxed text-[#FAFAFA]">
                    {banNotice.reason}
                  </p>
                  {formatBannedUntil(banNotice.bannedUntil) && (
                    <div className="font-mono-num inline-flex items-center rounded-lg border border-[#F87171]/35 bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-[#FCA5A5]">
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
              className="flex items-center gap-2 rounded-xl border border-[#F87171]/40 bg-[#F87171]/12 px-3 py-2.5 text-xs text-[#F87171]"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          </div>

          {/* Sticky Submit Footer */}
          <div className="safe-sheet-bottom flex shrink-0 items-center justify-end gap-2.5 border-t border-white/[0.1] bg-black/70 px-4 pt-3 backdrop-blur-xl sm:px-5 sm:pb-4">
            <button
              type="button"
              onClick={handleClose}
              disabled={submitting}
              className="btn-tactical glass-pill min-h-11 rounded-full px-4 py-2 text-xs font-semibold text-[#FAFAFA] disabled:opacity-40 sm:min-h-10 sm:rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || scanning || compressing || !compressed}
              className="btn-tactical font-display inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full glass-primary px-5 py-2 text-sm font-bold tracking-wider uppercase disabled:opacity-50 sm:min-h-10 sm:flex-none sm:rounded-xl"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Publishing...
                </>
              ) : scanning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Scanning...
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
