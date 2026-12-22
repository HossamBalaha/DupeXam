/** The IDE type layer: the workspace tab ids, dialog ids, toast shape, the full store state and the actions contract — one definition point every other slice imports. */
import type { DuplicateGroup, FileRecord, OperationRecord, ScanCriteria, ScanPreset, ScanProgress, ScanRoot, ScanState, ClipEntry } from "@/lib/dupexam/types";
import type { RecoveryManifest } from "@/lib/dupexam/executor";
import type { FilterState } from "@/lib/dupexam/results";
import type { Settings } from "@/lib/dupexam/settings";

/** The workspace tab ids (the center column: Scan setup, Results, the Smart Organizer's own tab and its cluster-preview tab — the last two are CLOSABLE; a reload restores only the permanent pair). */
export type WorkspaceTab = "scan" | "results" | "organizer" | "organizer-preview";

/** The auxiliary dialog ids (the merged right-rail surfaces, now modals — the rule builder is the Smart Organizer's composing surface; the organizer itself lives in its WORKSPACE TAB). */
export type AuxDialog = "strategies" | "recovery" | "operations" | "log" | "treemap" | "shortcuts" | "about" | "support" | "corpus" | "rulebuilder" | null;

/** The disposition wizard kinds. */
export type WizardKind = "move" | "trash" | "delete" | null;

/** One toast. */
export interface Toast {
  /** The toast id. */
  Id: number;
  /** The message. */
  Message: string;
  /** The severity. */
  Level: "info" | "success" | "warning" | "danger";
  /** The title. */
  Title: string;
  /** The inline action chip (e.g. Undo on a bulk-selection toast). */
  Action?: { Label: string; Run(): void };
  /** The creation timestamp (the stack sweeps expired entries). */
  Ts?: number;
  /** The dismissal deadline (the pause-on-hover sweep extends it while the card is hovered). */
  ExpiresAt?: number;
}

/** The resumable scan checkpoint (the enumerated tree persisted to IndexedDB — a 1M-file tree resumes without re-walking). */
export interface ScanCheckpoint {
  /** The checkpoint store id (one slot: "scan-checkpoint"). */
  Id: string;
  /** The root names the enumeration ran over. */
  RootNames: string[];
  /** The criteria snapshot the enumeration used. */
  Criteria: ScanCriteria;
  /** The enumerated records (hashes carry whatever the finished stages computed). */
  Files: FileRecord[];
  /** The last completed stage id ("enumerate" | "quick" | "full" | "grouping" | "verify" | "similar"). */
  Stage: string;
  /** The persisted timestamp. */
  SavedAt: number;
}

/** The full IDE state. */
/** The results surface modes (the five view modes the Results tab renders). */
export type ResultsViewMode = "table" | "cards" | "gallery" | "wins" | "dashboard";

export interface IdeState {
  /** The active workspace tab. */
  tab: WorkspaceTab;
  /** The scan roots. */
  roots: ScanRoot[];
  /** The enumerated files. */
  files: FileRecord[];
  /** The duplicate groups. */
  groups: DuplicateGroup[];
  /** The selected member indices. */
  selected: Set<number>;
  /** The keeper member indices. */
  keepers: Set<number>;
  /** The live scan state. */
  scan: ScanState;
  /** The scan progress payload. */
  progress: ScanProgress | null;
  /** The scan criteria (bound to the Scan tab controls). */
  criteria: ScanCriteria;
  /** The criteria snapshot of the last COMPLETED scan (the diff-criteria re-run compares against it). */
  lastScanCriteria: ScanCriteria | null;
  /** True when only the FILTER fields changed since the last scan (the re-run can skip re-hashing). */
  filterOnlyDiff: boolean;
  /** The results filter state. */
  filter: FilterState;
  /** The results view mode (grouped rows). */
  grouped: boolean;
  /** The results surface mode (table / cards / gallery / wins / dashboard — persisted, visible to the View menu and the command palette). */
  viewMode: ResultsViewMode;
  /** The expanded group indices. */
  expanded: Set<number>;
  /** The loaded settings. */
  settings: Settings;
  /** The toasts. */
  toasts: Toast[];
  /** The command palette open flag. */
  paletteOpen: boolean;
  /** The settings dialog open flag. */
  settingsOpen: boolean;
  /** The settings row to jump to and highlight when the dialog opens (a footer/status affordance names its row; consumed on open). */
  settingsTarget: string | null;
  /** The auxiliary dialog id (strategies/recovery/operations/log/treemap/shortcuts/about). */
  aux: AuxDialog;
  /** The disposition wizard kind. */
  wizard: WizardKind;
  /** The recovery manifest loaded into the recovery dialog. */
  recoveryManifest: RecoveryManifest | null;
  /** The per-entry restore report (the last restore's outcome lines — the dialog shows them). */
  restoreReport: { Path: string; Line: string; Ok: boolean }[] | null;
  /** True after a restore settled with every entry OK — the dialog locks its restore buttons (re-restoring a finished manifest only re-risks the files; loading a different manifest file resets the flag). */
  recoveryRestored: boolean;
  /** The operation history records. */
  operations: OperationRecord[];
  /** The bottom panel open flag. */
  bottomOpen: boolean;
  /** The sidebar (criteria rail) open flag. */
  sidebarOpen: boolean;
  /** True when the File System Access API exists (Chromium: handle grants + write dispositions). */
  hasFsAccess: boolean;
  /** True when ANY folder-grant path exists (FS API or the directory input — scans work everywhere). */
  canGrantFolders: boolean;
  /** The skeleton phase ("boot" on first mount, null when ready). */
  booting: boolean;
  /** The app wizard open flag (first-run or Help-invoked). */
  appWizardOpen: boolean;
  /** The guided tour open flag. */
  tourOpen: boolean;
  /** The live log entry count (ONE source for the output panel's tail badge — the panel re-renders from this count, not its own subscription bookkeeping). */
  logCount: number;
  /** True while a scan is in flight (criteria edits are locked — the sidebar disables its inputs until the run settles). */
  scanLocked: boolean;
  /** The saved scan presets. */
  presets: ScanPreset[];
  /** The persisted input-root names offered for session restore. */
  sessionRootNames: string[];
  /** The clipboard-history entries (the state mirror of ClipboardRing — the re-render trigger for the strip). */
  clipboard: ClipEntry[];
  /** The pinned member indices (rows pinned to the top of the table/cards while comparing). */
  pinned: Set<number>;
  /** The bulk-operation undo stack (10 deep): each entry carries the prior SELECTION and the prior KEEPER MARKS (Clear pushes both, so Undo restores both). */
  undoStack: { Selected: Set<number>; Keepers: Set<number> }[];
  /** The open group-detail index (the side card's target group; null closes it). */
  groupDetail: number | null;
  /** The suggested strategy id after a scan (null until offered, or after declined/applied). */
  suggestedStrategy: string | null;
  /** The score-floor live value (re-filters visible similar groups without a rescan). */
  scoreFloor: number;
  /** The keyboard-range anchor (Shift+Arrow extends from it; null resets). */
  rangeAnchor: number | null;
  /** The resumable checkpoint summary (root names + file count — the files ride IndexedDB, not the state). */
  checkpoint: { RootNames: string[]; FileCount: number; Stage: string; SavedAt: number } | null;
  /** The folder-loading label (non-null while a folder grant is being picked, walked or staged — the sidebar shows the spinner row and the grant-dependent controls disable until it clears; the 300ms skeleton minimum holds fast grants visible too). */
  rootLoading: string | null;
  /** The Smart Organizer's pending technique (set when the Organize menu opens a specific technique's flow; consumed once by the organizer tab). */
  organizerTechnique: import("@/lib/dupexam/organizer").OrganizeTechniqueId | null;
  /** True while the Smart Organizer's WORKSPACE TAB is open (the closable third tab — closing it falls back to the Scan tab). */
  organizerTabOpen: boolean;
  /** True while the Smart Organizer's cluster-preview tab is open (the closable fourth tab — it renders the analyzed plan like the Results tab so the collected groups are reviewable BEFORE anything moves). */
  organizerPreviewOpen: boolean;
  /** The organizer's last completed analysis (the files + the plan both organizer surfaces share — the tab restores its state from it after a close/reopen, and the preview tab renders it; null before the first analysis). */
  organizerSession: OrganizerSession | null;
  /** The tree epoch — bumped by EVERY tree-mutating operation (an organization, a restore, a move/trash/delete disposition). The results table and the organizer session each record the epoch they were built against; a mismatch means the on-disk tree no longer matches what the app is showing (files moved away, files returned), and both surfaces warn until a fresh scan/re-analysis replaces their data. */
  treeVersion: number;
  /** The tree epoch the CURRENT results were built against (null before the first scan completes). The results table compares it against treeVersion for its staleness banner. */
  resultsVersion: number | null;
}

/** The organizer's shared analysis result (the store slice the organizer tab writes and the preview tab reads). */
export interface OrganizerSession {
  /** The granted root's name the analysis ran over. */
  RootName: string;
  /** The technique the plan ran. */
  Technique: import("@/lib/dupexam/organizer").OrganizeTechniqueId;
  /** The technique's registry descriptor (the preview tab renders the detail panel from it without a registry re-lookup). */
  Descriptor: import("@/lib/dupexam/organizer").OrganizeTechnique;
  /** The threshold label ("" for the key-bucketed techniques). */
  Threshold: string;
  /** The enumerated files (the plan's Idx space — the preview's per-cluster rows read them). */
  Files: import("@/lib/dupexam/organizer").OrganizeFile[];
  /** The built plan (the cluster assignment + the summaries + the notes). */
  Plan: import("@/lib/dupexam/organizer").OrganizePlan;
  /** The destination folder the run will write into. */
  DestinationFolder: string;
  /** The conflict policy the run will use. */
  ConflictPolicy: "suffix" | "skip" | "overwrite";
  /** The dry-run flag the run will honor. */
  DryRun: boolean;
  /** The build timestamp. */
  BuiltAt: number;
  /** The tree epoch the analysis enumerated against (the staleness banner compares it against the live treeVersion — a restore, a disposition or another organization invalidates the plan's file list). */
  TreeVersion: number;
  /** True once the plan's organize run settled (the preview tab's Organize button disables — the files are already inside the destination tree; re-running the same plan is a no-op at best and a double-move at worst). */
  Settled: boolean;
}

/** The actions (stable reference, re-bound each render). */
export interface IdeActions {
  SetTab(tab: WorkspaceTab): void;
  AddRoot(grant: import("@/lib/dupexam/fs-compat").GrantedRoot): void;
  /** Set the folder-loading label (the spinner row + the disabled grant controls while a folder grant resolves; null clears). */
  SetRootLoading(label: string | null): void;
  RemoveRoot(idx: number): void;
  /** Remove EVERY granted root at once (the Folder roots header's Clear button — the same confirm-first contract RemoveRoot carries when scanned results exist). */
  ClearAllRoots(): void;
  ReorderRoots(from: number, to: number): void;
  RefreshRoot(idx: number): Promise<void>;
  RunScan(): void;
  RerunFiltered(): void;
  ResumeCheckpoint(): Promise<void>;
  DiscardCheckpoint(): Promise<void>;
  PauseScan(): void;
  ResumeScan(): void;
  CancelScan(): void;
  UpdateCriteria(patch: Partial<ScanCriteria>): void;
  ApplyStrategy(strategyId: string): void;
  InvertSelection(): void;
  ClearSelection(): void;
  SelectAll(): void;
  SelectByPattern(pattern: string): void;
  SelectCopyish(): void;
  /** The ONE unified per-group bulk select (the single selection-state contract every surface — the table's context menu, the group cards, the biggest-wins board, the gallery — dispatches): every FILTER-VISIBLE member of the group except hand-marked keepers, in ONE state write, with the range anchor left untouched (a bulk select is not a click). */
  SelectGroupMembers(groupIdx: number): void;
  ToggleMember(idx: number): void;
  ExtendSelection(toIdx: number, anchor: number | null): void;
  SetRangeAnchor(idx: number | null): void;
  ToggleGroup(groupIdx: number): void;
  MarkKeeper(idx: number): void;
  PinGroupKeeper(groupIdx: number, strategyId: string): void;
  UpdateFilter(patch: Partial<FilterState>): void;
  ResetFilter(): void;
  ToggleGrouped(): void;
  SetResultsView(mode: ResultsViewMode): void;
  UpdateSettings(patch: Partial<Settings>): void;
  ResetSettingsAll(): void;
  ImportSettingsText(text: string): boolean;
  ExportSettingsText(): string;
  OpenPalette(): void;
  ClosePalette(): void;
  TogglePalette(): void;
  /** Open the settings dialog, optionally jumping to (and highlighting) one indexed row. */
  OpenSettings(rowKey?: string): void;
  /** Consume the pending settings jump target (the dialog calls this after arming its highlight). */
  ClearSettingsTarget(): void;
  CloseSettings(): void;
  ToggleSettings(): void;
  OpenAux(dialog: Exclude<AuxDialog, null>): void;
  CloseAux(): void;
  ToggleAux(dialog: Exclude<AuxDialog, null>): void;
  OpenWizard(kind: Exclude<WizardKind, null>): void;
  CloseWizard(): void;
  ToggleBottom(): void;
  SetBottomOpen(open: boolean): void;
  ToggleSidebar(): void;
  Toast(message: string, level?: Toast["Level"], title?: string, action?: Toast["Action"]): void;
  DismissToast(id: number): void;
  /** Extend a toast's dismissal deadline by the configured duration (the pause-on-hover resume — leaving a hovered card restarts its clock instead of dismissing it instantly). */
  ExtendToast(id: number): void;
  /** The move destination — an FS-API directory handle (the browser) OR the native pair {NativePath, NativeName} (the desktop's native picker). */
  ExecuteMove(destination: FileSystemDirectoryHandle | { NativePath: string; NativeName: string }, structureMode: "preserve" | "flatten", conflictPolicy: "suffix" | "skip" | "overwrite", options?: DispositionOptions): Promise<void>;
  ExecuteTrash(trashRoot: FileSystemDirectoryHandle | null, options?: DispositionOptions): Promise<void>;
  ExecuteDelete(options?: DispositionOptions): Promise<void>;
  /** Re-run the last failed move/trash/delete over exactly its not-done rows (the completion toast's Retry action lands here; the snapshot pins the row set and the original parameters so a mid-session selection change never redirects a destructive retry). */
  RetryFailedDisposition(): void;
  LoadRecoveryText(text: string): boolean;
  /** The browser restore — one granted handle per required root name (the destination + the original trees). */
  RestoreRecovery(rootMap: Map<string, FileSystemDirectoryHandle>): Promise<void>;
  /** The desktop native restore — one remembered absolute path per required root name plus the destination's absolute path (the native-fs bridge moves every file back over the OS paths). */
  RestoreRecoveryNative(rootPaths: Map<string, string>, destinationPath: string): Promise<void>;
  RefreshOperations(): Promise<void>;
  ExportOperationsCsv(): void;
  /** The standalone interactive HTML report export (self-contained — opens in any browser, no app, no network). */
  ExportHtmlReport(): void;
  /** The SQLite export (the .sql companion + the .sqlite container). */
  ExportSqliteBundle(): void;
  /** The cryptographically signed audit export (the operations history + digest + ECDSA signature). */
  ExportSignedAudit(): void;
  /** The session snapshot export (.dupexam-session — the findings, filters and marks, reviewable elsewhere). */
  ExportSessionSnapshot(): void;
  /** The session-snapshot loader (restores a review copy onto a fresh boot). */
  ImportSessionSnapshot(): void;
  ApplyThemeNow(): void;
  OpenAppWizard(): void;
  CloseAppWizard(): void;
  StartTour(): void;
  EndTour(): void;
  SavePreset(label: string): boolean;
  DeletePreset(id: string): void;
  ApplyPreset(id: string): void;
  RestoreSessionRoot(name: string): Promise<boolean>;
  ClearSessionRoot(name: string): Promise<void>;
  CopyToClipboard(text: string, kind?: ClipEntry["Kind"]): Promise<boolean>;
  ClearClipboard(): void;
  PinMember(idx: number): void;
  UndoSelection(): void;
  SetGroupDetail(groupIdx: number | null): void;
  SetScoreFloor(value: number): void;
  DeclineStrategySuggestion(): void;
  SetSoundTheme(theme: "classic" | "gentle" | "alert"): void;
  /** Open the Smart Organizer WORKSPACE TAB (the closable third tab — the Organize menu's single entry point), optionally pre-selecting a technique. The tab opens with NO root requirement: it carries its own grant guidance when the root list is empty. */
  OpenOrganizer(technique?: import("@/lib/dupexam/organizer").OrganizeTechniqueId): void;
  /** Consume the pending organizer technique (the tab reads it once on open, then owns the picker). */
  ConsumeOrganizerTechnique(): void;
  /** Close the Smart Organizer's workspace tab (an in-flight run asks first; the active tab falls back to Scan). */
  CloseOrganizerTab(): void;
  /** Open the cluster-preview tab (the closable fourth tab — a completed organizer session required). */
  OpenOrganizerPreview(): void;
  /** Close the cluster-preview tab (the active tab falls back to the organizer tab when it was active). */
  CloseOrganizerPreview(): void;
  /** Write the organizer's completed analysis into the shared session (the tab and the preview render from it; it survives a tab close). The optional second argument lands the cluster-preview tab in the SAME write — the analysis-completion path MUST use it: a separate OpenOrganizerPreview call read the pre-render state (the store's read() sees the last RENDER), hit the "no session yet" branch in the very millisecond the session was being written, and toasted the false "No analysis yet" beside the completion toast. */
  SetOrganizerSession(session: OrganizerSession | null, openPreview?: boolean): void;
  /** Bump the tree epoch — call after EVERY settled tree mutation (an organization, a restore, a move/trash/delete disposition). The results table and the organizer session compare their recorded epoch against it and warn stale. */
  BumpTreeVersion(): void;
  /** Mark the organizer session's plan as already-organized (the Organize button disables — the same plan never double-moves). */
  MarkOrganizerSessionSettled(): void;
  /** Open the visual rule builder. */
  OpenRuleBuilder(): void;
  /** The one-click undo — the newest UNRESTORED organizer manifest loads into the RECOVERY dialog (the same preview, remembered-folders and restore-report flow a loaded .recovery file gets), so the undo reviews exactly like a restore before a single byte moves back. */
  UndoLastOrganization(): Promise<void>;
}

/** The disposition options the wizards pass through to the executor (the dry-run contract, the live progress and the cancel probe). */
export interface DispositionOptions {
  /** The dry-run mode: the exact destination paths render WITHOUT moving anything. */
  DryRun?: boolean;
  /** The per-file progress callback (done, total, the last destination path). */
  OnProgress?: (done: number, total: number, lastPath: string) => void;
  /** The cancel probe — a cancel flips it and the loop stops at the next file. */
  ShouldCancel?: () => boolean;
  /** The SECURE erase (the shred disposition — crypto-random overwrite passes before the unlink; the desktop build's bridge, an honest refusal elsewhere). */
  Secure?: boolean;
}

/** The context value = state + actions. */
export type IdeContextValue = IdeState & IdeActions;
