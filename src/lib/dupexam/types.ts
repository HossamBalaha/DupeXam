/** The domain types: file records, duplicate groups, scan criteria, roots and progress. */

/** A scanned file — `Members` arrays across the app hold indices into the files array. */
export interface FileRecord {
  /** The display path: rootName/relative/path/name.ext. */
  Path: string;
  /** The file name alone. */
  Name: string;
  /** The lowercase extension (with dot). */
  Ext: string;
  /** The size in bytes. */
  Size: number;
  /** The last-modified timestamp in ms since epoch. */
  Mtime: number;
  /** The index of the root this file was enumerated from. */
  RootIdx: number;
  /** The quick checksum (size-salted head+middle+tail 64 KB, any of the eight registered quick algorithms (SHA-256 the default)). */
  QuickHash: string | null;
  /** The full-file xxHash64 intermediate digest (the fast tier before the confirming SHA-256). */
  FastHash: string | null;
  /** The full SHA-256 digest. */
  FullHash: string | null;
  /** The perceptual image hash (dHash 8×8, 16 hex chars) — null for non-image files. */
  Phash: string | null;
  /** The best matching score seen (100 for exact duplicates). */
  Score: number;
  /** The duplicate group index or -1. */
  GroupIdx: number;
  /** Reserved: false for every record (kept for manifest compatibility). */
  Synthetic: boolean;
  /** Reserved: 0 for every record (kept for manifest compatibility). */
  Seed: number;
  /** True when the desktop bridge proved this path is a hard link (the inode carries more than one name on disk) or a symlink — such a record is NOT reclaimable by disposition (the bytes exist once; removing a link reclaims nothing), so the results row carries the link badge and the wasted-bytes math excludes it. Null/absent in the plain browser (no bridge — the flag is simply unknown, never guessed). */
  IsLink?: boolean | null;
}

/** A duplicate group — exact (same full hash) or similar (scored pair). */
export interface DuplicateGroup {
  /** The group index. */
  GroupIdx: number;
  /** Exact or similar. */
  Kind: "Exact" | "Similar";
  /** The shared full hash (null for similar groups). */
  Hash: string | null;
  /** The member file size (exact groups share it). */
  Size: number;
  /** The member indices into the files array. */
  Members: number[];
  /** The match score (100 for exact). */
  Score: number;
  /** The reclaimable bytes: (members-1)*size for both kinds — the exact groups' figure is a guarantee, the similar groups' is an estimate. */
  Wasted: number;
}

/** A scan root — a real granted folder (FS-API handle or directory-input grant). */
export interface ScanRoot {
  /** The root display name. */
  Name: string;
  /** The directory handle (null on directory-input roots — Firefox/Safari). */
  Handle: FileSystemDirectoryHandle | null;
  /** The provider mode: "fsapi" (Chromium handle) or "input" (directory-input file list). */
  Mode: "fsapi" | "input";
  /** The unified grant wrapper (file resolution over either provider). */
  Granted: import("./fs-compat").GrantedRoot;
  /** The staged file count (input roots know up front; -1 on FS-API roots until enumerated). */
  FileCount: number;
  /** Reserved: false (kept for session-snapshot compatibility). */
  Synthetic: boolean;
  /** Reserved: 0 (kept for session-snapshot compatibility). */
  Seed: number;
}

/** The persisted scan preset (named criteria + root list). */
export interface ScanPreset {
  /** The preset id. */
  Id: string;
  /** The display name. */
  Label: string;
  /** The saved criteria. */
  Criteria: ScanCriteria;
  /** The saved root names (informational — handles re-grant on use; input roots re-pick). */
  RootNames: string[];
  /** The creation timestamp. */
  CreatedAt: number;
}

/** The clipboard-history entry. */
export interface ClipEntry {
  /** The entry id. */
  Id: number;
  /** The copied text. */
  Text: string;
  /** Where it came from (path / name / hash / line). */
  Kind: "path" | "name" | "hash" | "line" | "other";
  /** The copy timestamp. */
  Ts: number;
}

/** The scan filter criteria. */
export interface ScanCriteria {
  /** The minimum file size as a parseable size string. */
  MinSize: string;
  /** The maximum file size as a parseable size string ("" = unbounded). */
  MaxSize: string;
  /** The included extensions (comma list, empty = all). */
  Exts: string;
  /** The glob-style exclude pattern. */
  Exclude: string;
  /** The glob-style include pattern (empty = everything; root:pattern targets one root — the includes counterpart of Exclude). */
  Includes: string;
  /** Skip hidden files (dot-prefixed names). */
  SkipHidden: boolean;
  /** Skip zero-byte files. */
  SkipZero: boolean;
  /** Run the similar-name analyzer after exact grouping. */
  Similar: boolean;
  /** The minimum similar score (0-100). */
  ScoreMin: number;
  /** The time-similarity horizon in days for similar matching (the fixed 180-day window is a setting now). */
  TimeHorizon: number;
  /** Byte-verify exact groups before reporting. */
  VerifyBytes: boolean;
}

/** The scan phase ids (mirrors the staged pipeline). */
export type ScanPhase = "idle" | "enumerate" | "quick" | "full" | "grouping" | "verify" | "similar" | "done" | "cancelled" | "error";

/** The live scan state. */
export interface ScanState {
  /** The current phase. */
  Phase: ScanPhase;
  /** True while paused. */
  Paused: boolean;
  /** True once the user cancelled. */
  Cancelled: boolean;
  /** The files enumerated so far. */
  FilesSeen: number;
  /** The files the criteria filtered out during the walk (hidden, zero-byte, size, extension, include/exclude — the kept-vs-staged difference the root chips otherwise hide; 0 when no filter rejected anything). */
  FilesFiltered: number;
  /** The bytes enumerated so far. */
  BytesSeen: number;
  /** The enumeration rate in files/second. */
  Rate: number;
  /** The scan start timestamp. */
  StartedAt: number;
  /** Reserved: always "real" (scans read granted roots only); kept for log compatibility. */
  Mode: "real";
  /** The cumulative bytes the hash stages READ from disk (quick samples + fast + full + verify pairs; memo hits read nothing). */
  BytesHashed: number;
  /** The quick-stage done counter (of QuickTotal size-collision candidates). */
  QuickDone: number;
  /** The quick-stage total counter. */
  QuickTotal: number;
  /** The fast-intermediate done counter (0 when the tier is off). */
  FastDone: number;
  /** The fast-intermediate total counter. */
  FastTotal: number;
  /** The full-hash done counter. */
  FullDone: number;
  /** The full-hash total counter. */
  FullTotal: number;
  /** The byte-verify done pair counter. */
  VerifyDone: number;
  /** The byte-verify total pair counter. */
  VerifyTotal: number;
  /** The size-collision candidate count the prefilter surfaced. */
  Candidates: number;
  /** The same-name-same-folder pre-match group count. */
  PreMatches: number;
  /** The duplicate groups found so far (live through the verify and similar stages). */
  GroupsFound: number;
  /** The members inside the live duplicate groups. */
  DuplicateFiles: number;
  /** The wasted bytes inside the live duplicate groups (exact groups only). */
  WastedLive: number;
  /** The digests the persistent digest cache served this scan (quick + fast + full; 0 when the cache is off, empty or still hydrating). */
  CacheHits: number;
  /** The files that reused at least one cached digest this scan. */
  CacheFiles: number;
  /** The estimated bytes never read because the persistent digest cache served them. */
  CacheBytes: number;
  /** The current stage's start timestamp (the per-stage elapsed and ETA read it). */
  StageStartedAt: number;
}

/** The scan progress payload emitted to the UI. */
export interface ScanProgress {
  /** The phase label. */
  Label: string;
  /** The completion ratio 0-1 (when measurable). */
  Ratio: number;
  /** The detail line (counts/rates). */
  Detail: string;
}

/** A disposition operation record (move/trash/delete/restore). */
export interface OperationRecord {
  /** The operation id (OP-YYYYMMDD-HHMMSS-XXXXXX). */
  OpId: string;
  /** The operation kind (ScanIssue marks per-file hash failures - the vanished/unreadable files the audit names; Organize marks the Smart Organizer's guarded moves). */
  Kind: "MoveToFolder" | "Trash" | "Delete" | "Restore" | "ScanIssue" | "Organize";
  /** The created timestamp. */
  CreatedAt: number;
  /** The affected file count. */
  TotalFiles: number;
  /** The affected byte count. */
  TotalBytes: number;
  /** The succeeded count. */
  Succeeded: number;
  /** The failed count. */
  Failed: number;
  /** The destination display name. */
  Destination: string;
}
