/** The in-memory ring-buffer logger (mirrors the classic DupeXam logger). */

/** The log levels. */
export const LOG_LEVELS: Record<string, number> = { debug: 10, info: 20, warn: 30, error: 40, critical: 50 };

/** One log entry. */
export interface LogEntry {
  /** The timestamp. */
  Ts: number;
  /** The level name. */
  Level: string;
  /** The message. */
  Message: string;
  /** The optional detail. */
  Detail: string;
  /** The monotonic sequence (stable React keys and same-millisecond disambiguation — two identical lines in one millisecond used to collide on the Ts-Level-Message key). */
  Seq: number;
}

/** The change-payload listeners receive: either one appended entry or a cleared marker (the UI re-reads the window). */
export type LogListener = (change: { Kind: "Append"; Entry: LogEntry } | { Kind: "Clear" }) => void;

/** The logger module — a bounded ring buffer with a TRUE O(1) per-insert trim (the old Entries.shift() moved up to MaxEntries slots on every insert once the ring was full — 20,000 slots per entry at the max capacity) and export helpers. */
export const Logger = {
  /** The ring store (the physical array; grows to MaxEntries and STAYS — the live window is a projection). */
  Ring: [] as LogEntry[],

  /** The write cursor (the slot the next full-ring overwrite targets; reset to 0 by Clear and SetMaxEntries so a refill always overwrites the TRUE oldest slot first — never a middle entry). */
  Head: 0,

  /** The dropped tally (entries that left the window: trimmed by the ring AND removed by Clear/shrink — the readout Dropped() serves; kept separate from the cursor so neither can corrupt the other). */
  DroppedCount: 0,

  /** The maximum entries kept. */
  MaxEntries: 5000,

  /** The listeners (the UI subscribes for live tailing; one subscription per surface). */
  Listeners: new Set<LogListener>(),

  /** The monotonic entry sequence (every entry carries one — stable keys, same-millisecond disambiguation). */
  Seq: 0,

  /** Append one entry. */
  Log(level: string, message: string, detail = ""): void {
    // The level gate (the own-property check — the old truthiness lookup let "constructor"/"toString" through as bogus levels).
    const leveled = Object.prototype.hasOwnProperty.call(LOG_LEVELS, level) ? level : "info";
    // The entry construction.
    const entry: LogEntry = { Ts: Date.now(), Level: leveled, Message: message, Detail: detail, Seq: this.Seq += 1 };
    // The O(1) append: the slot at Head is OVERWRITTEN (the head index advances; no shift, no splice — one write per entry at any capacity). The overwritten entry leaving the window counts into DroppedCount (the tally Head used to carry — Clear used to advance Head by the live length, which broke the write cursor: after a refill the cursor pointed at a MIDDLE slot and Log destroyed live entries while the true oldest survived).
    if (this.Ring.length < this.MaxEntries) {
      this.Ring.push(entry);
    } else {
      this.Ring[this.Head % this.MaxEntries] = entry;
      this.Head += 1;
      this.DroppedCount += 1;
    }
    // The listener fan-out.
    this.Listeners.forEach((listener) => listener({ Kind: "Append", Entry: entry }));
  },

  /** The live-entry count WITHOUT materializing the wrapped window (toolbar chips and header counts read this — the Entries getter slices and spreads two arrays once the ring wraps, a per-render cost a plain length must never pay). */
  get Count(): number {
    return this.Ring.length;
  },

  /** The live window projection (the bounded view; length never exceeds MaxEntries). */
  get Entries(): LogEntry[] {
    // The unwrapped view (the head slot onward, then the older tail — chronological order).
    if (this.Ring.length < this.MaxEntries) {
      return this.Ring;
    }
    const start = this.Head % this.MaxEntries;
    return [...this.Ring.slice(start), ...this.Ring.slice(0, start)];
  },

  /** Resize the ring capacity live (the settings change takes effect immediately — trims the window to the new bound, fires Clear so the UI re-reads). */
  SetMaxEntries(maxEntries: number): void {
    // The clamped bound (500–20000, the same contract as the settings input).
    const bounded = Math.max(500, Math.min(20000, Math.floor(maxEntries)));
    if (bounded === this.MaxEntries) {
      return;
    }
    // The chronological window captured BEFORE the bound mutates (the old order read this.Entries after assigning MaxEntries — on a GROW the getter's fast path returned the physical wrapped array, and the newest-before-oldest order was baked in permanently).
    const live = this.Entries.slice(-bounded);
    // The shrunk-away entries count into the dropped tally (a shrink from 20000 to 5000 discards up to 15000 — the old reset silently zeroed the readout).
    this.DroppedCount += Math.max(0, this.Ring.length - live.length);
    this.MaxEntries = bounded;
    // The shrink-to-fit rebuild (the live window re-materializes into a fresh bounded ring; a grow keeps the live entries and just widens the bound).
    this.Ring = live;
    this.Head = 0;
    this.Listeners.forEach((listener) => listener({ Kind: "Clear" }));
  },

  /** Convenience level wrappers. */
  Debug(message: string, detail = ""): void {
    this.Log("debug", message, detail);
  },
  Info(message: string, detail = ""): void {
    this.Log("info", message, detail);
  },
  Warn(message: string, detail = ""): void {
    this.Log("warn", message, detail);
  },
  Error(message: string, detail = ""): void {
    this.Log("error", message, detail);
  },
  Critical(message: string, detail = ""): void {
    this.Log("critical", message, detail);
  },

  /** Subscribe to append/clear changes. */
  OnEntry(listener: LogListener): () => void {
    // The subscription lifecycle.
    this.Listeners.add(listener);
    return () => this.Listeners.delete(listener);
  },

  /** Clear every entry. */
  Clear(): void {
    // The ring reset (the physical array empties and the WRITE CURSOR returns to slot 0 so the refill overwrites the true oldest first; the cleared entries count into DroppedCount — the tally, never the cursor).
    this.DroppedCount += this.Ring.length;
    this.Head = 0;
    this.Ring = [];
    this.Listeners.forEach((listener) => listener({ Kind: "Clear" }));
  },

  /** The dropped-count readout for the panel (how many entries left the window — trimmed by the ring AND cleared by Clear; the write cursor stays separate so the ring geometry never corrupts). */
  Dropped(): number {
    // The trim + clear tally.
    return this.DroppedCount;
  },

  /** The plain-text export (the trim header names how many lines fell off the ring before the window). An explicit window exports ONLY those entries — the per-level export path (warn-and-above diagnostics never bury the operator in debug noise). */
  ToText(slice?: LogEntry[]): string {
    // The line serialization (over the given window or the whole ring).
    const entries = slice ?? this.Entries;
    const header = this.DroppedCount ? `# ${this.DroppedCount.toLocaleString()} earlier entr${this.DroppedCount === 1 ? "y" : "ies"} fell off (or were cleared from) the ring before this window\n` : "";
    return header + entries.map((entry) => `[${new Date(entry.Ts).toISOString()}] ${entry.Level.toUpperCase().padEnd(8)} ${entry.Message}${entry.Detail ? ` — ${entry.Detail}` : ""}`).join("\n");
  },

  /** The CSV export (a comment line carries the trim count — CSV readers skip it). An explicit window exports only those entries (the per-level export path). */
  ToCsv(slice?: LogEntry[]): string {
    // The header plus rows (over the given slice or the whole ring — the per-level export path).
    const entries = slice ?? this.Entries;
    const header = this.DroppedCount ? `# dropped,${this.DroppedCount}\n` : "";
    const rows = entries.map((entry) => `${new Date(entry.Ts).toISOString()},"${entry.Level}","${entry.Message.replace(/"/g, '""')}","${(entry.Detail || "").replace(/"/g, '""')}"`);
    return header + ["timestamp,level,message,detail", ...rows].join("\n");
  },

  /** The JSON export (the trim count rides the document header). An explicit window exports only those entries (the per-level export path). */
  ToJson(slice?: LogEntry[]): string {
    // The serialized entries (over the given slice or the whole ring — the per-level export path).
    const entries = slice ?? this.Entries;
    return JSON.stringify({ _meta: { dropped: this.DroppedCount, entries: entries.length }, entries }, null, 2);
  },
};
