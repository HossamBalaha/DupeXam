/** The browser compatibility layer: a unified read-only root abstraction over the File System Access API (Chromium) and the directory-input fallback (Firefox, Safari 17+, mobile Chromium), so every browser can grant and scan real folders. Write-side dispositions stay FS-API-only and degrade to archive exports on browsers without it. */
import { Logger } from "./logger";

/** One file pulled from a granted root — the unified entry shape both providers emit. */
export interface RootEntry {
  /** The file object itself (always present — both providers can read bytes). */
  File: File;
  /** The path relative to the root (no leading slash; subfolders joined with /). */
  RelPath: string;
}

/** The root provider kinds. */
export type RootMode = "fsapi" | "input";

/** The runtime capability probe (SSR-safe): the FS API exists AND can show a picker. */
export function HasFsApi(): boolean {
  // The guarded probe (Firefox exposes showDirectoryPicker only behind flags — the standard check).
  return typeof window !== "undefined" && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === "function";
}

/** The runtime capability probe (SSR-safe): the directory input exists (webkitdirectory is non-standard but universally supported, including Firefox and Safari 17+). */
export function HasDirectoryInput(): boolean {
  // The attribute probe (a detached input element).
  return typeof document !== "undefined" && "webkitdirectory" in document.createElement("input");
}

/** The directory-acceptance predicate the FS-API walk consults per subdirectory (the scanner's compiled ExcludeDir finally reaches the provider walk — excluded directories are pruned before enumeration, not merely their files filtered after). */
export type DirFilter = (relPath: string) => boolean;

/** The granted-root wrapper one scan consumes: resolves files by relative path over EITHER provider. */
export class GrantedRoot {
  /** The display name. */
  public Name: string;
  /** The provider mode. */
  public Mode: RootMode;
  /** The FS-API handle (null on input roots). */
  public Handle: FileSystemDirectoryHandle | null;
  /** The input-root flat file map (RelPath → RootEntry; input roots enumerate everything up front). */
  public Files: Map<string, RootEntry> = new Map();
  /** The same-relative-path collision count from the last LoadFiles (dropped multi-folder picks that shared relative paths — surfaced as a toast). */
  public CollidedCount = 0;
  /** The root's ABSOLUTE disk path when the desktop bridge resolved it (input roots in the desktop build stage real files whose OS paths exist; null in the plain browser and on FS-API roots — whose sandboxed handles expose no disk path at all). */
  public OsPath: string | null = null;

  /** The FS-API constructor. */
  constructor(name: string, handle: FileSystemDirectoryHandle | null, mode: RootMode) {
    this.Name = name;
    this.Handle = handle;
    this.Mode = mode;
  }

  /** Stage the input root's files (called once with the picked file list before the scan). Same-relative-path entries from DIFFERENT dropped folders used to overwrite each other silently — the collision keeps BOTH under a disambiguated path and the count rides on the root for the toast. */
  LoadFiles(entries: { file: File; relPath: string }[]): number {
    // The staged map (one canonical entry per relative path).
    this.Files.clear();
    // The collision tally.
    let collided = 0;
    entries.forEach((entry) => {
      // The collision disambiguation (the first entry keeps the clean path; a later same-path entry gains a numeric suffix so no picked file is ever dropped).
      if (this.Files.has(entry.relPath)) {
        collided += 1;
        let suffix = 2;
        while (this.Files.has(`${entry.relPath} (${suffix})`)) {
          suffix += 1;
        }
        const disambiguated = `${entry.relPath} (${suffix})`;
        this.Files.set(disambiguated, { File: entry.file, RelPath: disambiguated });
        return;
      }
      this.Files.set(entry.relPath, { File: entry.file, RelPath: entry.relPath });
    });
    this.CollidedCount = collided;
    // The desktop OS-path derivation — an input root staged inside the Electron shell resolves its first file's disk path and strips the known relative prefix, so the whole root's absolute location is known for reveals, moves, deletes and the recovery restore (the plain browser keeps null: its input files carry no OS path).
    this.OsPath = ResolveRootOsPath(this, entries);
    return collided;
  }

  /** Enumerate every file entry (FS-API: the async iterator walk with per-directory pruning; input: the staged map's values — hidden and excluded paths are pruned by the caller's per-entry path check, one filter for both providers). The optional onDirError callback receives every directory the walk SKIPS (a folder deleted, renamed or locked mid-scan refuses its iterator with NotFoundError / SecurityError — the subtree is skipped with the reason named, never a whole-scan abort: the walk continues with the rest of the tree). */
  async *Enumerate(dirFilter?: DirFilter, onDirError?: (rel: string, reason: string) => void): AsyncGenerator<RootEntry> {
    // The input path: the staged entries.
    if (this.Mode === "input") {
      for (const entry of this.Files.values()) {
        yield entry;
      }
      return;
    }
    // The FS-API path: the explicit-stack walk (no recursion depth limit; the dir filter prunes excluded subtrees BEFORE their enumeration).
    if (!this.Handle) {
      return;
    }
    const stack: { dir: FileSystemDirectoryHandle; rel: string }[] = [{ dir: this.Handle, rel: "" }];
    while (stack.length) {
      // The current directory.
      const entry = stack.pop() as { dir: FileSystemDirectoryHandle; rel: string };
      // The async iterator drain (guarded: a directory that vanished or lost its grant between the push and the pop rejects its iterator — the error names the subtree and the walk moves on, exactly like the per-file vanish guard below).
      const iterator = (entry.dir as unknown as { values(): AsyncIterable<FileSystemFileHandle | FileSystemDirectoryHandle> }).values();
      try {
        for await (const child of iterator) {
          if (child.kind === "directory") {
            // The subdirectory push (hidden/excluded dirs pruned by the caller's filter at push time — whole subtrees skipped, not just their files).
            const rel = entry.rel ? `${entry.rel}/${child.name}` : child.name;
            if (dirFilter && !dirFilter(rel)) {
              continue;
            }
            stack.push({ dir: child as FileSystemDirectoryHandle, rel });
          } else {
            // The file stat (getFile throws on vanished entries — the caller guards).
            try {
              const file = await (child as FileSystemFileHandle).getFile();
              const rel = entry.rel ? `${entry.rel}/${child.name}` : child.name;
              yield { File: file, RelPath: rel };
            } catch {
              // The vanished file: skip silently.
            }
          }
        }
      } catch (dirError) {
        // The vanished/locked directory (the ROOT grant itself, or a subdirectory pushed before it was deleted/renamed): the subtree is skipped with the reason named to the callback — the scan keeps the rest of the tree instead of failing whole.
        const reason = String((dirError as Error)?.message ?? dirError);
        if (onDirError) {
          onDirError(entry.rel, reason);
        }
      }
    }
  }

  /** Resolve one file by relative path (the cache hit contract for the hash pipeline and the copy-export degradation). */
  async GetFile(relPath: string): Promise<File | null> {
    // The input path: the staged map.
    if (this.Mode === "input") {
      return this.Files.get(relPath)?.File ?? null;
    }
    // The FS-API path: the directory chain walk.
    if (!this.Handle) {
      return null;
    }
    const parts = relPath.split("/");
    let dir = this.Handle;
    for (let i = 0; i < parts.length - 1; i += 1) {
      try {
        dir = await dir.getDirectoryHandle(parts[i]);
      } catch {
        return null;
      }
    }
    try {
      return await (await dir.getFileHandle(parts[parts.length - 1])).getFile();
    } catch {
      return null;
    }
  }

  /** The root's file count (input roots know up front; FS-API roots discover lazily — -1). */
  get Count(): number {
    return this.Mode === "input" ? this.Files.size : -1;
  }
}

/** Serialize an input root for IndexedDB persistence (session restore) — the File blobs survive structured clone in every browser that supports the directory input, and the root's resolved ABSOLUTE disk path (the desktop build's reveal/move/delete location) rides along: a structured-cloned File loses the internal path webUtils reads, so without the persisted OsPath every restored root would degrade back to the browser fallbacks inside the desktop shell. */
export interface InputRootSnapshot {
  /** The root display name. */
  Name: string;
  /** The staged entries (path + the File itself). */
  Entries: { RelPath: string; File: File }[];
  /** The root's absolute disk path inside the desktop build (null in the plain browser — the restore stamps it back so reveals, moves and deletes keep working). */
  OsPath: string | null;
}

/** Snapshot an input root for persistence. */
export function SnapshotInputRoot(root: GrantedRoot): InputRootSnapshot | null {
  // The input-mode serialization (fsapi roots carry handles — they restore through their own permission re-query).
  if (root.Mode !== "input") {
    return null;
  }
  return { Name: root.Name, Entries: [...root.Files.values()].map((entry) => ({ RelPath: entry.RelPath, File: entry.File })), OsPath: root.OsPath };
}

/** Rehydrate an input root from a snapshot. */
export function RestoreInputRoot(snapshot: InputRootSnapshot): GrantedRoot {
  // The snapshot → grant wrapper.
  const root = new GrantedRoot(snapshot.Name, null, "input");
  root.LoadFiles(snapshot.Entries.map((entry) => ({ file: entry.File, relPath: entry.RelPath })));
  // The persisted disk path wins over the (always-null) staged re-derivation — a structured-cloned File carries no OS path for ResolveRootOsPath to read.
  if (snapshot.OsPath) {
    root.OsPath = snapshot.OsPath;
  }
  return root;
}

/** Open the folder picker — the best provider the environment has: the DESKTOP build stages the folder through the directory input (the OS file dialog returns real disk-backed files whose absolute paths the native-fs bridge can act on — reveals, moves, deletes and the recovery restore all work over them), the browser keeps the FS-API picker (its write dispositions work through handles), and the plain directory input remains the Firefox/Safari fallback. */
export async function PickFolder(): Promise<GrantedRoot | null> {
  // The desktop-build path: the directory input stages disk-backed files (the grant's OS path derives at staging time; the FS-API handle would carry none).
  if (GetDesktopBridge()) {
    return PickFolderViaInput();
  }
  // The FS-API path (the read-write grant: a scan reads bytes, and the dispositions — move, trash, delete — WRITE the granted tree through the same handle; a read-only grant made every browser disposition fail at the remove step, so the picker asks for read-write up front — the honest capability contract for a dedup workbench).
  if (HasFsApi()) {
    try {
      const handle = await (window as unknown as { showDirectoryPicker(options?: unknown): Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ mode: "readwrite" });
      return new GrantedRoot(handle.name, handle, "fsapi");
    } catch (error) {
      // The user's cancel (AbortError per the picker contract) resolves null; a REAL failure (SecurityError — too many pickers, a blocked feature) is surfaced instead of masquerading as a quiet cancel.
      if ((error as Error)?.name === "AbortError") {
        return null;
      }
      Logger.Warn("The folder picker failed", String((error as Error)?.message ?? error));
      return null;
    }
  }
  // The directory-input path (Firefox/Safari): a hidden input with webkitdirectory.
  return PickFolderViaInput();
}

/** Grant dropped FOLDERS — each dropped directory becomes a granted root with its REAL name: the FileSystemDirectoryHandle grant on Chromium/Electron (lazy enumeration), the walked entry-tree grant on Firefox/Safari 17+ (the real relative structure, not the flat name-only staging). Inside the DESKTOP shell each directory root also stamps its ABSOLUTE OS path: Electron exposes the dropped directory as a zero-byte File whose webUtils path is the FOLDER's own location, so reveals, moves, deletes and the recovery restore all work over the real disk location — an FS-API handle alone would carry none. Returns an empty list for drops that carry no directory (plain file drops stage through FilesFromDrop instead; the flat "dropped-files" virtual root a swallowed folder drop used to produce never appears again). */
export async function ResolveDroppedDirectories(dataTransfer: DataTransfer): Promise<GrantedRoot[]> {
  // The synchronous capture (the DataTransfer items die after the drop event's task — both resolvers and the parallel File read run inside it).
  const items = Array.from(dataTransfer.items ?? []);
  const files = Array.from(dataTransfer.files ?? []);
  // The captured descriptors: the handle promise (Chromium/Electron), the legacy entry (Firefox/Safari) and the parallel dropped File (the desktop OS-path source).
  const descriptors: { HandlePromise: Promise<FileSystemHandle | null> | null; Entry: FileSystemEntry | null; OsFile: File | null }[] = [];
  // The file-kind ordinal (files[k] aligns with the k-th file-kind ITEM, not with the raw item index — a mixed drop with text items would otherwise mispair them).
  let fileOrdinal = -1;
  items.forEach((item) => {
    // The file-kind gate (text/plain drops ignore).
    if (item.kind !== "file") {
      return;
    }
    fileOrdinal += 1;
    // The modern handle resolver (Chromium/Electron; preferred over the legacy entry when both exist).
    const getter = (item as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> }).getAsFileSystemHandle;
    // The legacy entry resolver (Firefox/Safari 17+ — synchronous).
    const entryGetter = (item as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry;
    // The parallel dropped File (Electron stages the dropped DIRECTORY itself here as a zero-byte File whose resolved path is the folder's own absolute location).
    const parallelFile = files[fileOrdinal] ?? null;
    if (typeof getter === "function") {
      descriptors.push({ HandlePromise: getter.call(item).catch(() => null), Entry: null, OsFile: parallelFile });
      return;
    }
    if (typeof entryGetter === "function") {
      try {
        descriptors.push({ HandlePromise: null, Entry: entryGetter.call(item), OsFile: parallelFile });
      } catch {
        // The entry resolution failed — this dropped item grants nothing.
        descriptors.push({ HandlePromise: null, Entry: null, OsFile: null });
      }
      return;
    }
    // No directory resolver exists (an old browser) — only the parallel File remains, useful solely as the desktop OS-path source for handle-less flows; a directory without either resolver stages nothing here.
    descriptors.push({ HandlePromise: null, Entry: null, OsFile: parallelFile });
  });
  // The granted roots.
  const roots: GrantedRoot[] = [];
  // The desktop bridge probe (absent in the plain browser — the OS-path stamp degrades to nothing).
  const bridge = GetDesktopBridge();
  for (const descriptor of descriptors) {
    // The handle path (Chromium/Electron): the real folder name + the lazy FS-API walk.
    if (descriptor.HandlePromise) {
      const handle = await descriptor.HandlePromise;
      if (handle && handle.kind === "directory") {
        const root = new GrantedRoot(handle.name, handle as FileSystemDirectoryHandle, "fsapi");
        // The desktop OS-path stamp — the parallel dropped File resolves to the folder's own absolute location, so the native bridge operations (reveal, move, delete, restore) work over the real disk path.
        if (bridge && descriptor.OsFile) {
          try {
            const osPath = bridge.resolveOsPath(descriptor.OsFile);
            if (osPath) {
              root.OsPath = osPath;
            }
          } catch {
            // The path resolution failed — the root still grants (the reveal and the dispositions degrade honestly).
          }
        }
        roots.push(root);
      }
      continue;
    }
    // The legacy entry path (Firefox/Safari): the walked input root — the REAL folder name and the REAL relative structure.
    if (descriptor.Entry && descriptor.Entry.isDirectory) {
      const staged: { file: File; relPath: string }[] = [];
      try {
        await WalkDirectoryEntry(descriptor.Entry as FileSystemDirectoryEntry, "", staged);
      } catch {
        // The tree walk failed — this dropped folder grants nothing.
        continue;
      }
      const root = new GrantedRoot(descriptor.Entry.name, null, "input");
      root.LoadFiles(staged);
      roots.push(root);
    }
  }
  return roots;
}

/** Read EVERY entry of one legacy directory reader — the reader returns at most 100 entries per call and signals the end with an empty array (stopping at the first non-empty batch silently dropped every later sibling). */
async function ReadAllDirectoryEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  // The accumulated children.
  const all: FileSystemEntry[] = [];
  for (;;) {
    // The next batch (the reader's 100-entry contract).
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) {
      return all;
    }
    all.push(...batch);
  }
}

/** Stage one legacy directory entry's whole tree into the flat entry list (depth-first; the real relative paths survive — the flat name-only staging lost every subfolder). */
async function WalkDirectoryEntry(entry: FileSystemDirectoryEntry, relPrefix: string, out: { file: File; relPath: string }[]): Promise<void> {
  // The reader drain (the full child list, not just the first 100).
  const children = await ReadAllDirectoryEntries(entry.createReader());
  for (const child of children) {
    // The child's relative path (subfolders joined with /).
    const rel = relPrefix ? `${relPrefix}/${child.name}` : child.name;
    if (child.isDirectory) {
      // The subtree walk.
      await WalkDirectoryEntry(child as FileSystemDirectoryEntry, rel, out);
      continue;
    }
    if (child.isFile) {
      // The file read (a vanished file rejects — it is skipped, never fatal to the walk).
      try {
        const file = await new Promise<File>((resolve, reject) => (child as FileSystemFileEntry).file(resolve, reject));
        out.push({ file, relPath: rel });
      } catch {
        // The vanished file: skip.
      }
    }
  }
}

/** Grant a dropped FILE LIST (Firefox/Safari: no getAsFileSystemHandle): the dropped files
 * stage as a virtual input root — the name rides the first item's relative root segment or
 * the "dropped-files" fallback; the scan treats it exactly like a directory-input grant. */
export function FilesFromDrop(dataTransfer: DataTransfer): { Name: string; Entries: { file: File; relPath: string }[] } | null {
  // The dropped file list.
  const files = Array.from(dataTransfer.files ?? []);
  if (!files.length) {
    return null;
  }
  // The root name: the first file's relative path root segment when present, else "dropped-files".
  const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || "";
  const rootName = firstRel.includes("/") ? firstRel.split("/")[0] : "dropped-files";
  // The entry list (the relative path with the root segment stripped when present).
  const entries = files.map((file) => {
    const raw = (file as File & { webkitRelativePath?: string }).webkitRelativePath || "";
    const stripped = raw && raw.includes("/") ? raw.split("/").slice(1).join("/") : file.name;
    return { file, relPath: stripped || file.name };
  });
  return { Name: rootName, Entries: entries };
}

/** The hidden directory-input grant (Firefox/Safari path) — resolves with the staged root or null on cancel. The cancel detection is event-driven (the modern cancel event where present, the focus heuristic otherwise) with NO long-navigation timeout: a deep tree browse takes as long as it takes. */
export function PickFolderViaInput(): Promise<GrantedRoot | null> {
  // The promise bridge.
  return new Promise((resolve) => {
    // The settled flag (double resolution guard — a late change after the timeout path never re-resolves).
    let settled = false;
    const settle = (value: GrantedRoot | null) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(value);
    };
    // The one-shot input element.
    const input = document.createElement("input");
    input.type = "file";
    (input as HTMLInputElement & Record<string, unknown>).webkitdirectory = true;
    input.multiple = true;
    input.style.display = "none";
    // The cancel sentinels: the modern cancel event when the browser fires it, the focus heuristic otherwise.
    let sawFocus = false;
    const onFocus = () => {
      // The dialog opened and returned focus once — a subsequent page interaction implies dismissal.
      if (sawFocus) {
        // A SECOND focus event with no files: settle as a cancel ONLY after a longer grace — a slow tree enumeration keeps input.files empty until the change event fires, and the old 400ms window discarded the user's pick on a tab-switch-and-return.
        window.setTimeout(() => {
          if (!settled && (input.files?.length ?? 0) === 0) {
            settle(null);
          }
        }, 1500);
        return;
      }
      sawFocus = true;
    };
    const onInteract = () => {
      // A pointerdown on OUR page while the dialog should be open = dismissal without files (only meaningful after the dialog had focus).
      if (sawFocus) {
        window.setTimeout(() => {
          if (!settled && (input.files?.length ?? 0) === 0) {
            settle(null);
          }
        }, 400);
      }
    };
    const onCancel = () => {
      // The modern cancel event (Chrome 113+, Safari 17+): authoritative dismissal.
      settle(null);
    };
    // The 15-minute silence watchdog (the comment PROMISED it — the hidden input plus two window listeners leak and the promise pends forever on a browser without the cancel event when no pointerdown follows the focus).
    const watchdog = window.setTimeout(() => settle(null), 15 * 60 * 1000);
    const cleanup = () => {
      // The shared teardown (every listener + the node itself — no detached-node change can fire after this).
      window.clearTimeout(watchdog);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pointerdown", onInteract);
      input.removeEventListener("cancel", onCancel);
      input.remove();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("pointerdown", onInteract);
    input.addEventListener("cancel", onCancel);
    input.addEventListener("change", () => {
      // The picked list.
      const files = Array.from(input.files ?? []);
      if (!files.length) {
        settle(null);
        return;
      }
      // The root name: the first file's webkitRelativePath root segment (the picked folder's name).
      const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || "";
      const rootName = firstRel.split("/")[0] || "picked-folder";
      // The entry list: path with the root segment stripped (a root-level file whose strip yields "" keeps its own name — the flat root's files, never a silent structure flatten on the Safari edge).
      const entries = files.map((file) => {
        const raw = (file as File & { webkitRelativePath?: string }).webkitRelativePath || "";
        const stripped = raw ? raw.split("/").slice(1).join("/") : file.name;
        return { file, relPath: stripped || file.name };
      });
      const root = new GrantedRoot(rootName, null, "input");
      root.LoadFiles(entries);
      settle(root);
    });
    document.body.appendChild(input);
    input.click();
    // The wait ends one of three ways: the change event (a pick), the cancel event / a post-focus pointerdown (a TRUE cancel), or the 15-minute silence watchdog — the watchdog settles null exactly like a cancel so the promise can never pend forever on a browser without the cancel event (a pick delivered after it is dropped by the settle-once guard; fifteen minutes of silence with no interaction is indistinguishable from abandonment).
  });
}

/** The scan-root record shape (the ide-state contract; the old inline literal moves here — one definition). */
export function ToScanRootRecord(root: GrantedRoot, fileCount: number): { Name: string; Handle: FileSystemDirectoryHandle | null; Mode: RootMode; Granted: GrantedRoot; FileCount: number; Synthetic: boolean; Seed: number } {
  // The wrapper (the GrantedRoot rides along for the scan path; Handle stays null on input roots).
  return { Name: root.Name, Handle: root.Handle, Mode: root.Mode, Granted: root, FileCount: fileCount, Synthetic: false, Seed: 0 };
}

/** The desktop-shell config snapshot (dupexam-desktop.json — the serving port, the update channel and the GPU / ANGLE fallback the Settings ▸ Desktop tab edits). */
export interface DesktopShellConfig {
  /** The serving port the desktop shell binds (default 3458; auto-incremented when busy — the saved pick applies at the next launch). */
  Port: number;
  /** The update channel: "stable" tracks the published releases; "beta" tracks pre-releases. */
  UpdateChannel: "stable" | "beta";
  /** True when hardware acceleration is disabled (software rendering — the most compatible fallback). */
  GpuDisabled: boolean;
  /** The picked ANGLE backend ("", "gl", "d3d11", "vulkan", "swiftshader" — empty uses the driver's own choice). */
  AngleBackend: string;
  /** True when the Downloads-folder watchdog is enabled. */
  WatchdogEnabled?: boolean;
  /** True when the watchdog suppresses its notification and window raise (the detection only logs). */
  WatchdogSilent?: boolean;
  /** The watchdog's watched folders (absolute paths). */
  WatchdogFolders?: string[];
  /** True when the battery-saver probe is on. */
  BatterySaver?: boolean;
  /** The config file's resolved source path (empty when no config exists yet — the defaults apply). */
  Source: string;
}

/** The desktop bridge contract (the preload's contextBridge shape — absent in the plain browser). */
interface DesktopBridge {
  /** The desktop marker. */
  isDesktop: boolean;
  /** Resolve a renderer File to its absolute OS path ("" when it has none). */
  resolveOsPath(file: File): string;
  /** Move one absolute path to the OS trash ({Ok, Reason} — the typed refusal carries the actual cause: a rate limit, a locked file, a vanished path; the old bare `false` rendered as one fixed misleading line). */
  trashFile(path: string): Promise<{ Ok: boolean; Reason?: string }>;
  /** Reveal one absolute path in the OS file manager with the entry preselected. */
  showInFolder(path: string): Promise<boolean>;
  /** Open one absolute path with the OS default application (an empty string or an error message returns from the shell). */
  openFile(path: string): Promise<boolean>;
  /** Read the desktop-shell config (null-shaped when the read fails — every caller degrades). */
  getDesktopConfig(): Promise<{ Ok: boolean; Config?: DesktopShellConfig }>;
  /** Write a validated patch into the desktop-shell config (the main process validates every key). */
  setDesktopConfig(patch: Record<string, unknown>): Promise<{ Ok: boolean; Message?: string }>;
  /** Open the NATIVE directory picker — {Ok, Path, Name} or {Ok: false, Cancelled} on a user cancel. */
  pickDirectory(): Promise<{ Ok: boolean; Path?: string; Name?: string; Cancelled?: boolean }>;
  /** Move one file across absolute OS paths with the conflict policy resolved in the main process. */
  moveFile(srcPath: string, destRootPath: string, relName: string, conflictPolicy: "suffix" | "skip" | "overwrite"): Promise<{ Ok: boolean; FinalName?: string; Reason?: string; Skipped?: boolean }>;
  /** Permanently delete one file by its absolute OS path. */
  deleteFile(path: string): Promise<{ Ok: boolean; Reason?: string }>;
  /** Write one text file into an existing absolute folder. */
  writeTextFile(dirPath: string, fileName: string, text: string): Promise<{ Ok: boolean }>;
  /** Remove one folder ONLY when it is empty (the artifacts cleanup; a non-empty folder is refused). */
  removeEmptyDir(path: string): Promise<{ Ok: boolean }>;
  /** Probe one absolute path. */
  pathExists(path: string): Promise<{ Ok: boolean; Exists?: boolean; IsDir?: boolean }>;
  /** The byte size of one absolute path (the native restore's already-restored check compares it against the manifest — a mere existence probe accepted ANY file as "already restored"). */
  fileSize(path: string): Promise<{ Ok: boolean; Size?: number }>;
  /** One file's timestamps (BirthMs is 0 when the platform keeps no birth time — the organizer falls back to the modification time and says so). */
  fileTimes(path: string): Promise<{ Ok: boolean; BirthMs?: number; MtimeMs?: number }>;
  /** Probe one absolute path's link status ({Ok, IsSymlink, IsHardLink, LinkCount, Target}) — the scan's hard-link/symlink detection (a bridge-absent browser gets {Ok:false} and treats the file as ordinary). */
  linkInfo(path: string): Promise<{ Ok: boolean; IsSymlink?: boolean; IsHardLink?: boolean; LinkCount?: number; Target?: string }>;
  /** The taskbar-progress report (the live scan ratio, -1 to clear — the window's taskbar button carries the bar). */
  setProgress(ratio: number): Promise<{ Ok: boolean }>;
  /** Privacy scrubbing: zero the EXIF/ID3 header region in place at an absolute path (JPEG APP segments, ID3v2 blocks — the payloads stay byte-identical). */
  stripMetadata?(path: string): Promise<{ Ok: boolean; BytesStripped?: number }>;
  /** The shred disposition: overwrite the bytes with crypto-random passes, then unlink (the content is not recoverable from the freed blocks). */
  secureErase?(path: string): Promise<{ Ok: boolean; Reason?: string }>;
  /** The volume classification for the SSD/HDD/network auto-tuning (Kind: "ssd" | "hdd" | "network" | "unknown"). */
  driveInfo?(path: string): Promise<{ Ok: boolean; Kind?: "ssd" | "hdd" | "network" | "unknown"; Rotational?: boolean | null; Label?: string }>;
  /** The battery-saver probe ({OnBattery, ChargePercent} — the scan throttle reads it on the desktop build). */
  powerState?(): Promise<{ Ok: boolean; OnBattery?: boolean; ChargePercent?: number | null }>;
  /** The multi-GB byte verification through windowed reads in the main process (the RAM stays bounded at two 8 MiB buffers). */
  mmapVerify?(pathA: string, pathB: string): Promise<{ Ok: boolean; Identical?: boolean }>;
  /** POST one scan-summary JSON to a LOOPBACK-ONLY webhook (a remote endpoint is refused in the main process). */
  postWebhook?(url: string, body: unknown): Promise<{ Ok: boolean; Status?: number; Reason?: string }>;
  /** Append one fsynced line to the crash-resilient incremental recovery manifest (every completed move is on disk before the next starts). */
  appendManifestLine?(dirPath: string, fileName: string, line: string): Promise<{ Ok: boolean }>;
}

/** Derive an input root's ABSOLUTE disk path inside the desktop shell — the first staged file's resolved OS path minus its own relative prefix. The plain browser returns null (its input files carry no OS path; the app's browser flows never need one). */
function ResolveRootOsPath(root: GrantedRoot, entries: { file: File; relPath: string }[]): string | null {
  // The bridge probe (absent in the plain browser).
  const bridge = GetDesktopBridge();
  if (!bridge || !entries.length) {
    return null;
  }
  try {
    // The first staged file's disk path.
    const first = bridge.resolveOsPath(entries[0].file);
    if (!first) {
      return null;
    }
    // The known relative prefix (the first entry's own path under the root).
    const firstRel = entries[0].relPath;
    const normalized = first.replace(/\\/g, "/");
    if (firstRel && normalized.endsWith(`/${firstRel}`)) {
      // The prefix strip — the root's absolute path is the file's path minus the relative segment.
      const stripped = normalized.slice(0, normalized.length - firstRel.length - 1);
      return stripped || null;
    }
    // A root-level file (the relative prefix IS the file name) — the parent folder is the root path.
    const slash = normalized.lastIndexOf("/");
    return slash > 0 ? normalized.slice(0, slash) : null;
  } catch {
    return null;
  }
}

/** The desktop bridge accessor (null in the plain browser — every caller degrades instead of crashing). */
export function GetDesktopBridge(): DesktopBridge | null {
  // The guarded probe (the bridge only exists inside the Electron shell).
  const bridge = (globalThis as unknown as { dupexamDesktop?: DesktopBridge }).dupexamDesktop;
  return bridge && typeof bridge === "object" && bridge.isDesktop === true ? bridge : null;
}

/** The reveal outcome: the desktop opens the file manager with the entry preselected; the browser copies the containing folder path instead (a web page can never open the OS file manager). */
export interface RevealOutcome {
  /** What happened: revealed (the file manager opened), copied (the folder path landed on the clipboard) or failed (the file could not be resolved). */
  Kind: "revealed" | "copied" | "failed";
  /** The containing folder path that was acted on (rootName/parent…). */
  FolderPath: string;
}

/** Reveal one enumerated file in the system file manager (desktop) — the browser degrades to copying the containing folder path. The desktop path resolves the absolute location from EITHER the root's known disk path (the input-grant desktop build) OR the file object's own OS path, then lets the shell reveal it; the root's display name prefixes the folder path so the clipboard text names the granted folder too. */
export async function RevealFileInFolder(root: GrantedRoot, relPath: string): Promise<RevealOutcome> {
  // The containing folder path (the last path segment dropped; root-level files keep the root name alone).
  const folderRel = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
  const folderPath = folderRel ? `${root.Name}/${folderRel}` : root.Name;
  // The desktop path: the root's known disk path joins the relative location, OR the file object's own resolved OS path; either way the shell reveals the entry preselected.
  const bridge = GetDesktopBridge();
  if (bridge) {
    try {
      // The absolute candidate from the root's disk path first (the desktop grant derives it at staging time).
      if (root.OsPath) {
        const absolute = `${root.OsPath}/${relPath}`;
        const revealed = await bridge.showInFolder(absolute);
        if (revealed) {
          return { Kind: "revealed", FolderPath: folderPath };
        }
      }
      // The file-object resolution fallback (input roots read the staged map; FS-API roots walk the chain).
      const file = await root.GetFile(relPath);
      // The staged/dropped files carry no on-disk path in every browser — the input grant and the reveal contract both degrade then.
      const osPath = file ? bridge.resolveOsPath(file) : "";
      if (osPath) {
        const revealed = await bridge.showInFolder(osPath);
        if (revealed) {
          return { Kind: "revealed", FolderPath: folderPath };
        }
      }
    } catch {
      // The bridge path failed — the copy degradation below still gives the user something.
    }
  }
  // The browser degradation: the folder path lands on the clipboard (the caller toasts the reason); a denied clipboard still names the folder through the returned path.
  let copied = false;
  try {
    await navigator.clipboard.writeText(folderPath);
    copied = true;
  } catch {
    // The clipboard permission was denied — the outcome still names the folder so the caller can surface it.
  }
  return { Kind: copied ? "copied" : "failed", FolderPath: folderPath };
}

/** The open outcome: the desktop opened the file with the default application; the browser opened the bytes in a new tab, or failed when the file could not be read. */
export interface OpenFileOutcome {
  /** What happened: opened (the default app / a new tab), or failed (the file could not be resolved or opened). */
  Kind: "opened" | "failed";
  /** The file path that was acted on (the root display name prefixes the relative path). */
  FilePath: string;
}

/** Open one enumerated file with the OS default application (desktop) — the browser degradation opens the file's own bytes in a new tab through a blob URL (images, PDFs and text render; other types download), because a web page can never reach the OS default-application mapping. The desktop path resolves the absolute location from EITHER the root's known disk path OR the file object's own OS path, exactly like the reveal contract. */
export async function OpenFileWithDefaultApp(root: GrantedRoot, relPath: string): Promise<OpenFileOutcome> {
  // The display path (the root name prefixes the relative location, the same shape the reveal toast names).
  const filePath = `${root.Name}/${relPath}`;
  // The desktop path: the root's known disk path joins the relative location, OR the file object's own resolved OS path; either way the shell opens it with the OS default application.
  const bridge = GetDesktopBridge();
  if (bridge) {
    try {
      // The absolute candidate from the root's disk path first (the desktop grant derives it at staging time).
      if (root.OsPath) {
        const absolute = `${root.OsPath}/${relPath}`;
        if (await bridge.openFile(absolute)) {
          return { Kind: "opened", FilePath: filePath };
        }
      }
      // The file-object resolution fallback (input roots read the staged map; FS-API roots walk the chain).
      const file = await root.GetFile(relPath);
      const osPath = file ? bridge.resolveOsPath(file) : "";
      if (osPath && (await bridge.openFile(osPath))) {
        return { Kind: "opened", FilePath: filePath };
      }
    } catch {
      // The bridge path failed — the browser degradation below still gives the user something.
    }
  }
  // The browser degradation: the file's own bytes in a new tab (the granted File object IS readable — a blob URL renders it in the browser; the popup blocker can still refuse, which reads as a failure). The "noopener" feature is deliberately OFF — a noopener open returns null by contract, which would read as a failed open.
  try {
    const file = await root.GetFile(relPath);
    if (file) {
      const url = URL.createObjectURL(file);
      const opened = window.open(url, "_blank");
      // The deferred revoke (an immediate revoke kills the new tab's load in Firefox).
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      if (opened) {
        return { Kind: "opened", FilePath: filePath };
      }
    }
  } catch {
    // The read or the open failed — the failure outcome below names the file.
  }
  return { Kind: "failed", FilePath: filePath };
}
