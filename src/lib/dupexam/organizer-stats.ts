"use client";

/** The live organizer-analysis statistics store — the organizer's mirror of the scan's own live-statistics store (scan-stats.ts). The analyze flow's hot progress ticks (the enumeration walk, the fingerprint lanes, the plan build) write here instead of string-only status lines, so the organizer card can render a scan-style statistics window (the enumerating count, the sample-read done/total pair, the failure count, the elapsed clock, the live lane figure) while ONLY the organizer surfaces re-render — the same external pub/sub discipline that keeps a scan's 8-10 Hz ticks off the menubar, the sidebar and every dialog. The analysis PHASE rides here too (the organizer dialog's own phase state stays local; this store is what the statistics window reads). */
import * as React from "react";

/** The organizer analysis phases (mirrors the dialog's local Phase union — kept separate so the store holds no dialog imports). */
export type OrganizerAnalysisPhase = "idle" | "enumerating" | "fingerprinting" | "planning" | "ready";

/** The live analysis counters. */
export interface LiveOrganizerStats {
  /** The live phase. */
  Phase: OrganizerAnalysisPhase;
  /** True while the analysis is paused (the pause parks between jobs — the scan's own contract). */
  Paused: boolean;
  /** The files the walk accepted so far (the enumeration phase). */
  FilesSeen: number;
  /** The summed size of the enumerated files. */
  BytesSeen: number;
  /** The fingerprint done/total pair (the content techniques). */
  SamplesDone: number;
  /** The fingerprint total. */
  SamplesTotal: number;
  /** The bytes the fingerprint lanes read so far (the sampled heads, not the whole files). */
  BytesSampled: number;
  /** The fingerprint failures so far (the honest board). */
  SamplesFailed: number;
  /** The last distinct failure reasons (the first 3 — the window renders them as named classes). */
  FailureReasons: string[];
  /** The analysis's start timestamp (0 while idle). */
  StartedAt: number;
  /** The current phase's start timestamp (the stage clock). */
  StageStartedAt: number;
  /** The live worker-lane count the fingerprint pool sized to (0 before the pool spins up). */
  Lanes: number;
  /** True when the run fell back to the main-thread inline path (the honest slower-path notice). */
  InlineFallback: boolean;
  /** The last file a lane reported (the scan's "what is happening right now" line). */
  LastFile: string;
}

/** The idle baseline. */
export function EmptyOrganizerStats(): LiveOrganizerStats {
  return { Phase: "idle", Paused: false, FilesSeen: 0, BytesSeen: 0, SamplesDone: 0, SamplesTotal: 0, BytesSampled: 0, SamplesFailed: 0, FailureReasons: [], StartedAt: 0, StageStartedAt: 0, Lanes: 0, InlineFallback: false, LastFile: "" };
}

/** The store: the current stats, the listener set and the mutation API (a Set patch merges shallowly and notifies once). */
const listeners = new Set<() => void>();
let current: LiveOrganizerStats = EmptyOrganizerStats();

/** Read the current snapshot (useSyncExternalStore's getSnapshot). */
export function GetLiveOrganizerStats(): LiveOrganizerStats {
  return current;
}

/** Merge one patch and notify (the analysis runner's write path). */
export function SetLiveOrganizerStats(patch: Partial<LiveOrganizerStats>): void {
  current = { ...current, ...patch };
  listeners.forEach((listener) => listener());
}

/** Merge through the previous snapshot (the delta paths — bytes accumulate). */
export function ApplyLiveOrganizerStats(patch: (prev: LiveOrganizerStats) => Partial<LiveOrganizerStats>): void {
  current = { ...current, ...patch(current) };
  listeners.forEach((listener) => listener());
}

/** The subscription registrar. */
export function SubscribeLiveOrganizerStats(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The React hook — the organizer card and its statistics window re-render on every patch; nothing else does. */
export function useLiveOrganizerStats(): LiveOrganizerStats {
  return React.useSyncExternalStore(SubscribeLiveOrganizerStats, GetLiveOrganizerStats, GetLiveOrganizerStats);
}

/** The pause/resume contract (the scan's registered-waiter mirror): the analysis parks BETWEEN jobs — a fingerprint lane finishes its current file and the pool dispatches nothing further until the resume pulse. The waiters list settles on resume or cancel so the parked loop never spins. */
const pauseWaiters: (() => void)[] = [];

/** Park the caller until the resume/cancel pulse (the pause probe re-checks between waits). */
export function WaitForOrganizerResume(): Promise<void> {
  return new Promise((resolve) => {
    pauseWaiters.push(resolve);
  });
}

/** Fire every parked waiter (resume or cancel — both unblock). */
export function WakeOrganizerWaiters(): void {
  const waiters = [...pauseWaiters];
  pauseWaiters.length = 0;
  waiters.forEach((waiter) => waiter());
}
