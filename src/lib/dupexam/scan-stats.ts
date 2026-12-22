"use client";

/** The live scan-statistics store — an external pub/sub outside React state. The scan runner's hot progress ticks (the 8-10 Hz enumeration and stage counters) write here instead of the IDE context, so ONLY the surfaces that display live figures (the scan surface card, the status chips) re-render while a scan works — the menubar, the sidebar, the results view and every dialog stop re-rendering ten times a second for the whole run. Stage TRANSITIONS (phase flips, group counts, selection state) still ride the IDE context: they are rare, they gate UI locks, and they belong to the application state. The store is a module singleton with useSyncExternalStore subscribers. */
import * as React from "react";
import type { ScanPhase } from "./types";

/** The live counters (the hot half of the ScanState shape — the figures that change 8-10 times a second while a scan runs). */
export interface LiveScanStats {
  /** The live phase (mirrored here so the chip reads one store). */
  Phase: ScanPhase;
  /** The paused flag. */
  Paused: boolean;
  /** The enumerated-file count. */
  FilesSeen: number;
  /** The files the criteria FILTERED OUT during the walk (hidden, zero-byte, size, extension, include/exclude — the kept-vs-staged difference the root chips otherwise hide). */
  FilesFiltered: number;
  /** The enumerated-byte total. */
  BytesSeen: number;
  /** The enumeration rate (files per second since the scan started). */
  Rate: number;
  /** The quick-stage done/total pair. */
  QuickDone: number;
  QuickTotal: number;
  /** The fast-stage done/total pair. */
  FastDone: number;
  FastTotal: number;
  /** The full-stage done/total pair. */
  FullDone: number;
  FullTotal: number;
  /** The verify-stage done/total pair. */
  VerifyDone: number;
  VerifyTotal: number;
  /** The bytes the hash and verify stages have read. */
  BytesHashed: number;
  /** The prefilter's size-collision candidate count. */
  Candidates: number;
  /** The same-folder/name/size pre-match count. */
  PreMatches: number;
  /** The groups found so far. */
  GroupsFound: number;
  /** The duplicate-file count inside the live groups. */
  DuplicateFiles: number;
  /** The reclaimable bytes inside the live exact groups. */
  WastedLive: number;
  /** The digest-cache hit counters. */
  CacheHits: number;
  CacheFiles: number;
  CacheBytes: number;
  /** The scan's start timestamp. */
  StartedAt: number;
  /** The current stage's start timestamp. */
  StageStartedAt: number;
  /** The live progress card (label, ratio, detail). */
  ProgressLabel: string;
  ProgressRatio: number;
  ProgressDetail: string;
  /** The live worker-lane figure (the auto governor's current allocation; equals the pinned count when not auto). */
  LiveLanes: number;
  /** The pinned lane count (the setting's resolved figure — the governor's baseline). */
  PinnedLanes: number;
  /** True when the auto governor is ramping the lane count. */
  Governor: boolean;
  /** The GPU accelerator status ("" while probing, a label when engaged). */
  GpuLabel: string;
  /** True when the GPU lane is hashing quick checksums. */
  GpuActive: boolean;
  /** True while the GPU worker's adapter probe (the Ready handshake) is still in flight — the accelerator row shows the probing state from scan start instead of appearing only when the handshake lands, so the accelerator is visible on EVERY scan, not just the ones slow enough for the probe to beat the quick stage. */
  GpuProbe: boolean;
  /** When the current probe began (the probing row names its own elapsed age, so a wedged driver reads as "probing… 8s" and retires at the 12s probe timeout instead of hanging forever). */
  GpuProbeStartedAt: number;
  /** The quick checksums the enumeration OVERLAP hashed while the walk still ran (the streaming scheduler's counter — the scan card's pre-hash row and the completion log read it). */
  StreamedQuick: number;
  /** The jobs the GPU lane has SERVED so far this scan (the pool's honest accelerator accounting, published on every quick-stage tick — zero after a fully cache-served stage is an honest idle, not a vanished accelerator). */
  GpuJobsServed: number;
  /** The digest-memo hits the shared cache has served so far this scan (both the within-tree memo and the cross-root twins — the cache-served sparkline charts its per-second delta; a flat zero on a cold tree is an honest cold cache, not a dead chart). */
  MemoHits: number;
  /** The peak live worker-lane allocation this scan reached (the governor's high-water mark — the Hardware panel names it beside the live figure so a ramp that already shrank back stays visible). */
  PeakLanes: number;
  /** The machine's approximate RAM in GB (navigator.deviceMemory — a Chromium hint rounded to a power of two, 0 where the browser does not expose it; the Hardware panel names the unknown honestly). */
  DeviceMemoryGb: number;
  /** The machine's logical core count (navigator.hardwareConcurrency — the hardware card's CPU lanes row and the governor ceiling read it; 0 before the first scan bootstraps it). */
  CpuCores: number;
}

/** The idle baseline (a fresh scan resets to this before its first tick). */
export function EmptyLiveStats(): LiveScanStats {
  return { Phase: "idle", Paused: false, FilesSeen: 0, FilesFiltered: 0, BytesSeen: 0, Rate: 0, QuickDone: 0, QuickTotal: 0, FastDone: 0, FastTotal: 0, FullDone: 0, FullTotal: 0, VerifyDone: 0, VerifyTotal: 0, BytesHashed: 0, Candidates: 0, PreMatches: 0, GroupsFound: 0, DuplicateFiles: 0, WastedLive: 0, CacheHits: 0, CacheFiles: 0, CacheBytes: 0, StartedAt: 0, StageStartedAt: 0, ProgressLabel: "", ProgressRatio: 0, ProgressDetail: "", LiveLanes: 0, PinnedLanes: 0, Governor: false, GpuLabel: "", GpuActive: false, GpuProbe: false, GpuProbeStartedAt: 0, StreamedQuick: 0, GpuJobsServed: 0, MemoHits: 0, PeakLanes: 0, DeviceMemoryGb: 0, CpuCores: 0 };
}

/** The store: the current stats, the listener set and the mutation API (a Set patch merges shallowly and notifies once). */
const listeners = new Set<() => void>();
let current: LiveScanStats = EmptyLiveStats();

/** The live snapshot for useSyncExternalStore's getSnapshot (a stable reference between patches — the identity only changes when a patch lands). */
export function GetLiveScanStats(): LiveScanStats {
  return current;
}

/** Merge one patch into the live stats and notify the subscribers (one notification per patch — the throttled writers already coalesce the bursts). */
export function SetLiveScanStats(patch: Partial<LiveScanStats>): void {
  current = { ...current, ...patch };
  listeners.forEach((listener) => listener());
}

/** Merge one FUNCTIONAL patch (the delta writers — the byte cursors read the previous figure to compute the next). */
export function ApplyLiveScanStats(patch: (prev: LiveScanStats) => Partial<LiveScanStats>): void {
  current = { ...current, ...patch(current) };
  listeners.forEach((listener) => listener());
}

/** The subscription registrar (useSyncExternalStore's subscribe). */
export function SubscribeLiveScanStats(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The React hook — the subscribing component re-renders on every patch; every other component does not. */
export function useLiveScanStats(): LiveScanStats {
  return React.useSyncExternalStore(SubscribeLiveScanStats, GetLiveScanStats, GetLiveScanStats);
}
