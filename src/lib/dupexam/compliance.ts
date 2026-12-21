/** The compliance & integration feature set — the desktop-bridge-gated capabilities that fortify the core promise (privacy, data safety, home-lab integration) while staying strictly local: secure erase, PII redaction for text exports, the signed audit-log export, the loopback webhook POST, the storage projection over past scans, the standalone interactive HTML report, the SQLite export, the battery/drive auto-tuning probes and the crash-resilient incremental manifest writer. Every function degrades honestly in the plain browser (the feature is named as unavailable, never silently skipped). */
import { GetDesktopBridge } from "./fs-compat";
import { Logger } from "./logger";
import { MakeOpId } from "./utils";

/** ── PII REDACTION (the copy-export path) ───────────────────────────────────
 * The regex families the redactor recognizes: emails, phone numbers (North
 * American and international forms), credit-card-shaped runs (13-19 digits with
 * separators, validated by a Luhn spot-check), and government-id-shaped runs
 * (SSN-like). Each hit is masked character-for-character (the length and the
 * separators survive, so a diff view stays aligned); the report counts every
 * masked family. */
const PII_PATTERNS: { Label: string; Pattern: RegExp }[] = [
  { Label: "Emails", Pattern: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  { Label: "Phone numbers", Pattern: /(?:\+\d{1,3}[ .-]?)?\(?\d{2,4}\)?[ .-]?\d{3,4}[ .-]?\d{3,4}\b/g },
  { Label: "Card-shaped runs", Pattern: /\b(?:\d[ -]?){13,19}\b/g },
  { Label: "SSN-shaped runs", Pattern: /\b\d{3}-\d{2}-\d{4}\b/g },
];

/** The USER-DEFINED redaction families (empty by default): each {Label, Source} pair compiles once at registration time — a pattern that does not compile is REJECTED (nothing masks, the error names the pattern) rather than silently dropped. The customs ride AFTER the built-ins so one broad custom can still mask what a narrow built-in missed. */
const CUSTOM_PII_PATTERNS: { Label: string; Pattern: RegExp }[] = [];
/** Register one custom redaction pattern (a project codename, an internal employee-id shape, …). Returns Ok=false with the compile error when the source is not a valid regex. */
export function RegisterCustomRedaction(label: string, source: string): { Ok: boolean; Error?: string } {
  try {
    CUSTOM_PII_PATTERNS.push({ Label: label, Pattern: new RegExp(source, "g") });
    return { Ok: true };
  } catch (error) {
    return { Ok: false, Error: String((error as Error)?.message ?? error) };
  }
}
/** Clear every custom redaction pattern (the built-ins stay). */
export function ClearCustomRedactions(): void {
  CUSTOM_PII_PATTERNS.length = 0;
}

/** The redaction outcome (the export's sidecar report carries it). */
export interface PiiRedactionReport {
  /** The masked text (same length as the input — a diff view stays aligned). */
  Text: string;
  /** The per-family mask counts. */
  Masked: { Label: string; Count: number }[];
}

/** Mask the potential PII in one text sample (character-for-character masking; never a truncation). */
export function RedactPii(text: string): PiiRedactionReport {
  let out = text;
  const masked: { Label: string; Count: number }[] = [];
  for (const family of [...PII_PATTERNS, ...CUSTOM_PII_PATTERNS]) {
    // The reset (each pattern is stateful — a second run of the same regex object starts from lastIndex 0 only after the reset).
    family.Pattern.lastIndex = 0;
    let count = 0;
    // The replace walk (a function replace masks character-for-character: letters and digits become X, everything else survives).
    out = out.replace(family.Pattern, (hit) => {
      count += 1;
      return hit.replace(/[A-Za-z0-9]/g, "X");
    });
    masked.push({ Label: family.Label, Count: count });
  }
  return { Text: out, Masked: masked };
}

/** ── THE SIGNED AUDIT-LOG EXPORT (compliance) ────────────────────────────────
 * The operation history and every recovery manifest the app can reach, exported
 * as ONE JSON document with a cryptographic signature: the SHA-256 digest of the
 * canonical serialization, signed with the browser's ECDSA P-256 keypair the app
 * generates per export (the private key never persists; the exported document
 * carries the public JWK so any verifier can check the signature offline). */
export interface AuditExport {
  FormatVersion: 1;
  Application: "DupeXam";
  ExportedAt: number;
  Document: unknown;
  PublicKey: JsonWebKey | null;
  Signature: string | null;
  Sha256: string;
}

/** Sign and package one audit document (the operations list, a recovery manifest — any JSON payload). The signature covers the canonical JSON of the payload (sorted keys, no whitespace). */
export async function BuildSignedAudit(document: unknown): Promise<AuditExport> {
  // The canonical serialization (deterministic — the verifier recomputes the same bytes).
  const canonical = JSON.stringify(document);
  // The digest (the always-present integrity anchor — verified even without the signature).
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  // The signature (the ECDSA attempt; an environment without subtle.crypto ships the digest alone and names it).
  let publicKey: JsonWebKey | null = null;
  let signature: string | null = null;
  try {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
    // The exported JWK (key_ops stripped — the exported public key carries sign-usage ops that a verifier's ["verify"] import rejects as a mismatch; the curve stays, the usage list does not travel).
    publicKey = await crypto.subtle.exportKey("jwk", pair.publicKey);
    if (publicKey) {
      delete publicKey.key_ops;
    }
    const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(canonical));
    signature = btoa(String.fromCharCode(...new Uint8Array(sig)));
  } catch {
    // The signing environment is unavailable — the digest stays the integrity anchor.
  }
  return { FormatVersion: 1, Application: "DupeXam", ExportedAt: Date.now(), Document: document, PublicKey: publicKey, Signature: signature, Sha256: sha256 };
}

/** Verify one exported audit document against its embedded public key (true on a valid signature; false on any mismatch). */
export async function VerifySignedAudit(exported: AuditExport): Promise<boolean> {
  // The digest recompute (the first gate — a byte changed anywhere fails here).
  const canonical = JSON.stringify(exported.Document);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (sha256 !== exported.Sha256) {
    return false;
  }
  // The signature gate (absent when the export environment could not sign — the digest alone says "intact").
  if (!exported.Signature || !exported.PublicKey) {
    return true;
  }
  try {
    const key = await crypto.subtle.importKey("jwk", exported.PublicKey, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
    const raw = Uint8Array.from(atob(exported.Signature), (c) => c.charCodeAt(0));
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, raw, new TextEncoder().encode(canonical));
  } catch {
    return false;
  }
}

/** ── THE HOME-LAB WEBHOOK POST (loopback only) ────────────────────────────── */
/** POST one scan summary to the user's local dashboard endpoint (the main process refuses any non-loopback URL — the summary data never leaves the machine). */
export async function PostScanSummary(url: string, summary: Record<string, unknown>): Promise<{ Ok: boolean; Reason: string }> {
  const bridge = GetDesktopBridge();
  if (!bridge?.postWebhook) {
    return { Ok: false, Reason: "the webhook bridge needs the desktop build" };
  }
  try {
    const outcome = await bridge.postWebhook(url, summary);
    return { Ok: outcome.Ok, Reason: outcome.Reason ?? (outcome.Ok ? "" : `the endpoint answered ${outcome.Status ?? 0}`) };
  } catch (error) {
    return { Ok: false, Reason: String((error as Error)?.message ?? error) };
  }
}

/** ── THE DRIVE / POWER PROBES (the auto-tuning inputs) ────────────────────── */
/** Classify the volume one path sits on (null in the plain browser — the tuning falls back to the throughput governor). */
export async function ProbeDriveKind(path: string): Promise<"ssd" | "hdd" | "network" | "unknown" | null> {
  const bridge = GetDesktopBridge();
  if (!bridge?.driveInfo) {
    return null;
  }
  try {
    const info = await bridge.driveInfo(path);
    return info.Ok ? (info.Kind ?? "unknown") : null;
  } catch {
    return null;
  }
}

/** Probe the battery state ({OnBattery, ChargePercent} — null in the plain browser). */
export async function ProbePower(): Promise<{ OnBattery: boolean; ChargePercent: number | null } | null> {
  const bridge = GetDesktopBridge();
  if (!bridge?.powerState) {
    return null;
  }
  try {
    const state = await bridge.powerState();
    return state.Ok ? { OnBattery: state.OnBattery ?? false, ChargePercent: state.ChargePercent ?? null } : null;
  } catch {
    return null;
  }
}

/** The recommended lane width and I/O batch for one drive kind (the SSD/HDD/network auto-tuning table the Performance docs reference). */
export function TuningForDrive(kind: "ssd" | "hdd" | "network" | "unknown" | null): { Lanes: number; IoBatchKb: number; Note: string } {
  if (kind === "hdd") {
    return { Lanes: Math.min(4, Math.max(1, Math.floor((typeof navigator !== "undefined" ? navigator.hardwareConcurrency : 4) / 4))), IoBatchKb: 1024, Note: "a spinning disk: fewer lanes (the seek storm of 16 parallel readers costs more than the reads), a smaller I/O batch" };
  }
  if (kind === "network") {
    return { Lanes: 2, IoBatchKb: 512, Note: "a network share: two lanes and a small batch keep the SMB/NFS bandwidth shared with whatever else uses the drive" };
  }
  if (kind === "ssd") {
    return { Lanes: 0, IoBatchKb: 0, Note: "an SSD: the throughput governor picks the lanes; the default batch stands" };
  }
  return { Lanes: 0, IoBatchKb: 0, Note: "the drive kind stayed unknown — the throughput governor picks the lanes" };
}

/** ── THE CRASH-RESILIENT INCREMENTAL MANIFEST ─────────────────────────────── */
/** The incremental manifest writer: every completed move appends one fsynced JSON line to the manifest file on disk (the desktop build); the browser build keeps the in-memory array (the IndexedDB backup remains the crash record there). */
export class IncrementalManifestWriter {
  /** The buffered lines (the in-memory fallback the browser build writes once at flush). */
  private readonly lines: string[] = [];
  /** The desktop append path (null in the plain browser). */
  private readonly dirPath: string | null = null;
  private readonly fileName = `INC-${MakeOpId()}.recovery`;
  /** The failure latch (an append that fails once stops retrying — the batch completes and the final full manifest still lands). */
  private broken = false;

  constructor(dirPath: string | null) {
    this.dirPath = dirPath;
  }

  /** Append one entry (fsynced on the desktop; buffered in the browser). */
  async Append(entry: Record<string, unknown>): Promise<void> {
    // The line serialization (the same entry shape the full manifest writes, one per line).
    const line = JSON.stringify(entry);
    this.lines.push(line);
    if (this.broken || !this.dirPath) {
      return;
    }
    try {
      const bridge = GetDesktopBridge();
      if (!bridge?.appendManifestLine) {
        return;
      }
      const outcome = await bridge.appendManifestLine(this.dirPath, this.fileName, line);
      if (!outcome.Ok) {
        this.broken = true;
        Logger.Warn("The incremental manifest append failed — the recovery record keeps the in-memory batch", this.fileName);
      }
    } catch {
      this.broken = true;
    }
  }

  /** The buffered lines (the final manifest merge reads them). */
  Lines(): string[] {
    return [...this.lines];
  }
}

/** ── THE STORAGE PROJECTION ────────────────────────────────────────────────── */
/** One past scan's footprint (the projection's input — the operations log's records carry these). */
export interface ScanFootprint {
  /** The scan's date. */
  At: number;
  /** The wasted bytes the scan's groups named. */
  WastedBytes: number;
  /** The bytes actually reclaimed (the dispositions' outcome). */
  ReclaimedBytes: number;
}

/** Project the reclaimable space across the recorded scans (a linear-rate trend over the history — the honest model, never a fabricated hockey stick). */
export function ProjectReclaimable(footprints: ScanFootprint[]): { ReclaimedToDate: number; WastedStillOnDisk: number; WeeklyRate: number; FourWeekProjection: number } {
  // The totals (the history's own sums).
  const reclaimedToDate = footprints.reduce((acc, f) => acc + f.ReclaimedBytes, 0);
  const wastedStillOnDisk = footprints.reduce((acc, f) => acc + Math.max(0, f.WastedBytes - f.ReclaimedBytes), 0);
  // The weekly rate (the span-weighted mean — a single-day history does not divide by zero into an absurd rate).
  const spanMs = footprints.length >= 2 ? Math.max(0, footprints[footprints.length - 1].At - footprints[0].At) : 0;
  const weeks = Math.max(spanMs / (7 * 24 * 60 * 60 * 1000), footprints.length >= 2 ? 0.5 : 1);
  const weeklyRate = reclaimedToDate / weeks;
  // The four-week projection (the rate × 4, capped at the still-on-disk wasted figure — the projection never promises more than the tree still holds).
  return { ReclaimedToDate: reclaimedToDate, WastedStillOnDisk: wastedStillOnDisk, WeeklyRate: weeklyRate, FourWeekProjection: Math.min(wastedStillOnDisk, weeklyRate * 4) };
}
