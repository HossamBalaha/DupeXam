"use client";

/** The scan surfaces — the sidebar column (root management, criteria, the run controls) plus the workspace surface (the live progress card and the empty-state guidance). */
import * as React from "react";
import { useIde, useModals, IsScanning } from "@/components/dupexam/ide-state";
import { CheckpointRootsAccessible } from "@/components/dupexam/ide-scan";
import { useLiveScanStats } from "@/lib/dupexam/scan-stats";
import type { ScanCriteria } from "@/lib/dupexam/types";
import { FormatBytes, FormatDurationMs, ParseSize } from "@/lib/dupexam/utils";
import { PickFolder, ResolveDroppedDirectories, FilesFromDrop, GrantedRoot, GetDesktopBridge } from "@/lib/dupexam/fs-compat";
import { Scanner } from "@/lib/dupexam/scanner";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import {Pause,  ArrowDown, ArrowUp, CalendarRange, ChevronDown, ClipboardCopy, Cpu, Database, Eraser, EyeOff, FileSearch, Files, FileX2, FolderPlus, Gauge, HardDrive, ListFilter, Loader2, Monitor, Package, Play, Plus, Ruler, RotateCw, Scale, ScanSearch, Sparkles, Timer, Trash2, ExternalLink } from "lucide-react";
import { HintProvider } from "@/components/dupexam/hint";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { UseString } from "@/lib/dupexam/strings";
import { APP_LINKS } from "@/lib/dupexam/config";
import { FindHashAlgo } from "@/lib/dupexam/hash-algos";

/** The field help affordance: a "?" glyph whose card opens on hover/focus AND PINS on click — the pinned card stays open until a second click, Escape, or a pointer-down outside, so the text can actually be read (the old hover card vanished the moment the mouse left the glyph, and clicking the glyph hid the tip before it could be read). An EXPLICIT affordance: it works even when the hover-hint setting is off. */
function FieldHelp({ text }: { text: string }) {
  // The controlled open state (hover/focus open it, the click pins it).
  const [open, setOpen] = React.useState(false);
  // The pinned flag (a pinned card ignores hover-leave and blur — only the explicit closes unpin it).
  const pinned = React.useRef(false);
  // The click pin toggle (a second click unpins and closes the card).
  const togglePin = () => {
    pinned.current = !pinned.current;
    setOpen(pinned.current);
  };
  // The outside pointer-down close (a click anywhere else unpins and closes the pinned card — the same light-dismiss contract a popover carries).
  React.useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-field-help-card], [data-field-help-trigger]")) {
        return;
      }
      pinned.current = false;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);
  // The wrapped glyph (HintProvider mounts per affordance so the Criteria column needs no shared provider).
  return (
    <HintProvider>
      <TooltipPrimitive.Root open={open}>
        <TooltipPrimitive.Trigger asChild>
          <button type="button" data-field-help-trigger aria-label="What does this criterion do? Click to keep the explanation open." aria-expanded={open} onMouseEnter={() => { if (!pinned.current) { setOpen(true); } }} onMouseLeave={() => { if (!pinned.current) { setOpen(false); } }} onFocus={() => { if (!pinned.current) { setOpen(true); } }} onBlur={() => { if (!pinned.current) { setOpen(false); } }} onClick={togglePin} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); pinned.current = false; setOpen(false); } }} className="flex size-3.5 shrink-0 items-center justify-center rounded-full border border-[var(--border)] text-[9px] font-bold leading-none text-[var(--text-muted)] hover:border-[var(--primary)] hover:text-[var(--primary)]">
            ?
          </button>
        </TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content data-field-help-card side="right" sideOffset={4} className="z-50 max-w-[280px] rounded-md border bg-[var(--surface)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--text)] shadow-md">
            <span className="whitespace-pre-line">{text}</span>
            <span className="mt-1 block text-[10px] text-[var(--text-muted)]">Click the ? again (or press Escape) to close this card.</span>
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </HintProvider>
 );
}

/** One labeled field row (the sidebar's compact contract — the optional help rides the "?" affordance next to the label). */
function Field({ label, hint, help, icon: Icon, children }: { label: string; hint?: string; help?: string; icon?: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  // The row layout.
  return (
    <div className="flex items-center gap-2 py-1.5 text-xs">
      <label className="flex w-28 shrink-0 items-center gap-1.5 text-[var(--text-muted)]">
        {Icon ? <Icon className="size-3.5 shrink-0 opacity-70" aria-hidden="true" /> : null}
        {label}
        {help ? <FieldHelp text={help} /> : null}
      </label>
      <div className="flex min-w-0 flex-1 items-center gap-2" title={hint}>
        {children}
      </div>
    </div>
 );
}

/** One section header (the sidebar's grouped sections). */
function Section({ title, children, actions, dataTutorial }: { title: string; children: React.ReactNode; actions?: React.ReactNode; dataTutorial?: string }) {
  // The section block (the optional anchor lets the guided tour spotlight a section without wrapping it).
  return (
    <section className="border-b px-3 py-2.5 last:border-b-0" data-tutorial={dataTutorial}>
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
 );
}

/** The size unit registry (the Min/Max size fields — one number input plus this unit list). */
const SIZE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;
type SizeUnit = (typeof SIZE_UNITS)[number];

/** Decompose a byte count into the largest unit that keeps the amount at or above 1 (whole amounts preferred, up to two decimals; 0 stays "0 B"). Exported for the regression suite (the size fields' unit-list design reads it). */
export function DecomposeSize(bytes: number): { amount: string; unit: SizeUnit } {
  // The zero/NaN guard.
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return { amount: "0", unit: "B" };
  }
  // The unit ladder walk (the largest fitting unit wins so "1536 KB" reads as "1.5 MB").
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < SIZE_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  // The trimmed amount (integers never carry decimals; fractional amounts keep at most two).
  const rounded = Math.round(value * 100) / 100;
  return { amount: String(rounded), unit: SIZE_UNITS[unitIndex] };
}

/** The size field: a number input plus a unit list (the Min and the Max fields share one design; the Max adds the "No cap" unit entry that clears the bound). */
function SizeField({ value, allowNoCap, disabled, ariaLabel, onCommit }: { value: string; allowNoCap?: boolean; disabled?: boolean; ariaLabel: string; onCommit(next: string): void }) {
  // The external decomposition (the Max's empty string means no cap).
  const decomposed = React.useMemo(() => {
    if (allowNoCap && !value.trim()) {
      return { amount: "", unit: "nocap" as const };
    }
    return DecomposeSize(ParseSize(value || "0"));
  }, [value, allowNoCap]);
  // The typed draft + the picked unit (the external value never snaps the field mid-edit).
  const [draftAmount, setDraftAmount] = React.useState(decomposed.amount);
  const [draftUnit, setDraftUnit] = React.useState<string>(decomposed.unit);
  const focused = React.useRef(false);
  React.useEffect(() => {
    // The external resync (a preset apply, the settings mirror or the wizard writing through) — skipped while the field holds the user's focus.
    if (focused.current) {
      return;
    }
    setDraftAmount(decomposed.amount);
    setDraftUnit(decomposed.unit);
  }, [decomposed]);
  // The commit (the criteria store always receives the parseable string form — "512 KB", "1.5 MB", "0 B" or "" for no cap).
  const emit = (amount: string, unit: string) => {
    if (unit === "nocap") {
      onCommit("");
      return;
    }
    const parsed = Number(amount.replace(",", "."));
    const safe = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0;
    onCommit(`${safe} ${unit}`);
  };
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      <Input
        type="text"
        inputMode="decimal"
        value={draftAmount}
        disabled={disabled || draftUnit === "nocap"}
        onChange={(event) => { setDraftAmount(event.target.value); emit(event.target.value, draftUnit); }}
        onFocus={() => { focused.current = true; }}
        onBlur={() => { focused.current = false; const parsed = Number(draftAmount.replace(",", ".")); if (Number.isFinite(parsed) && parsed > 0) { setDraftAmount(String(Math.round(parsed * 100) / 100)); } else { setDraftAmount(decomposed.amount); setDraftUnit(decomposed.unit); } }}
        aria-label={ariaLabel}
        className="h-7 w-20 min-w-14 flex-1 text-xs tabular"
      />
      <Select value={draftUnit} onValueChange={(next) => { setDraftUnit(next); emit(draftAmount, next); }} disabled={disabled}>
        <SelectTrigger className="h-7 min-w-14 flex-1 text-xs" aria-label={`${ariaLabel} unit`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {SIZE_UNITS.map((unit) => (
              <SelectItem key={unit} value={unit}>{unit}</SelectItem>
            ))}
            {allowNoCap && <SelectItem value="nocap">no cap</SelectItem>}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}

/** Split a pattern field into tokens on commas outside brace groups ({a,b} keeps its commas — the same grammar the scanner reads). Exported for the regression suite (the multi-pick pickers' toggle semantics ride on it). */
export function SplitTokens(field: string): string[] {
  // The walker state.
  const out: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of field) {
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
    }
    if (ch === "," && depth === 0) {
      out.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  out.push(current.trim());
  return out.filter(Boolean);
}

/** Expand one token into its leaf alternatives ({a,b} → a and b; a plain token is itself). Exported for the regression suite. */
export function TokenLeaves(token: string): string[] {
  // The brace expansion (case-insensitive comparisons downstream — the raw leaves return here).
  if (!token.includes("{")) {
    return [token];
  }
  return [...token.matchAll(/\{([^}]*)\}/g)].flatMap((match) => match[1].split(",").map((leaf) => leaf.trim())).filter(Boolean);
}

/** Remove one leaf from the token list (a plain token drops whole; a brace group sheds the leaf and collapses when it empties). Exported for the regression suite (the picker's untick path). */
export function RemoveLeaf(tokens: string[], leaf: string): string[] {
  // The rebuilt token list.
  const out: string[] = [];
  tokens.forEach((token) => {
    const leaves = TokenLeaves(token).map((entry) => entry.toLowerCase());
    if (!leaves.includes(leaf.toLowerCase())) {
      out.push(token);
      return;
    }
    if (token === leaf) {
      return;
    }
    // The brace group minus the leaf (a single survivor sheds the braces).
    const rebuilt = token.replace(/\{([^}]*)\}/g, (whole, body) => {
      const kept = String(body).split(",").map((entry) => entry.trim()).filter((entry) => entry && entry.toLowerCase() !== leaf.toLowerCase());
      return kept.length === 0 ? "" : kept.length === 1 ? kept[0] : `{${kept.join(",")}}`;
    });
    const clean = rebuilt.trim();
    if (clean) {
      out.push(clean);
    }
  });
  return out;
}

/** One picker item (each carries the exact tokens it writes into the field). */
interface PickItem { Id: string; Label: string; Hint?: string; Tokens: string[] }

/** The common exclude targets (the Exclude picker's list — folder noise every scan usually skips). */
export const EXCLUDE_ITEMS: PickItem[] = [
  { Id: "node_modules", Label: "node_modules", Hint: "JavaScript dependency trees", Tokens: ["node_modules"] },
  { Id: ".git", Label: ".git", Hint: "Git repository internals", Tokens: [".git"] },
  { Id: ".dupexam-trash", Label: ".dupexam-trash", Hint: "DupeXam's own trash folder", Tokens: [".dupexam-trash"] },
  { Id: "__pycache__", Label: "__pycache__", Hint: "Python bytecode caches", Tokens: ["__pycache__"] },
  { Id: ".venv", Label: ".venv", Hint: "Python virtual environments", Tokens: [".venv"] },
  { Id: ".cache", Label: ".cache", Hint: "Tool caches", Tokens: [".cache"] },
  { Id: ".idea", Label: ".idea", Hint: "JetBrains project files", Tokens: [".idea"] },
  { Id: ".vs", Label: ".vs", Hint: "Visual Studio project files", Tokens: [".vs"] },
  { Id: ".next", Label: ".next", Hint: "Next.js build output", Tokens: [".next"] },
  { Id: "build", Label: "build", Hint: "Build output folders", Tokens: ["build"] },
  { Id: "dist", Label: "dist", Hint: "Distribution output folders", Tokens: ["dist"] },
  { Id: "target", Label: "target", Hint: "Rust/Java build output", Tokens: ["target"] },
  { Id: "bin", Label: "bin", Hint: "Binary output folders", Tokens: ["bin"] },
  { Id: "obj", Label: "obj", Hint: "Object-file folders", Tokens: ["obj"] },
  { Id: "tmp", Label: "tmp", Hint: "Temporary folders", Tokens: ["tmp"] },
  { Id: "*.bak", Label: "*.bak", Hint: "Backup file copies", Tokens: ["*.bak"] },
  { Id: "*.tmp", Label: "*.tmp", Hint: "Temporary file copies", Tokens: ["*.tmp"] },
  { Id: "*.old", Label: "*.old", Hint: "Old file copies", Tokens: ["*.old"] },
  { Id: ".DS_Store", Label: ".DS_Store", Hint: "macOS folder metadata", Tokens: [".DS_Store"] },
  { Id: "Thumbs.db", Label: "Thumbs.db", Hint: "Windows folder thumbnails", Tokens: ["Thumbs.db"] },
  { Id: "desktop.ini", Label: "desktop.ini", Hint: "Windows folder settings", Tokens: ["desktop.ini"] },
];

/** The common extension groups (the Extensions picker's list — a tick writes the whole group, an untick removes it). */
const EXTENSION_ITEMS: PickItem[] = [
  { Id: "images", Label: "Images", Hint: ".jpg .jpeg .png .gif .webp .bmp .svg .heic", Tokens: [".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".svg", ".heic"] },
  { Id: "videos", Label: "Videos", Hint: ".mp4 .mov .avi .mkv .webm", Tokens: [".mp4", ".mov", ".avi", ".mkv", ".webm"] },
  { Id: "audio", Label: "Audio", Hint: ".mp3 .wav .flac .m4a .ogg", Tokens: [".mp3", ".wav", ".flac", ".m4a", ".ogg"] },
  { Id: "documents", Label: "Documents", Hint: ".pdf .doc .docx .txt .md .odt", Tokens: [".pdf", ".doc", ".docx", ".txt", ".md", ".odt"] },
  { Id: "spreadsheets", Label: "Spreadsheets", Hint: ".xls .xlsx .csv .ods", Tokens: [".xls", ".xlsx", ".csv", ".ods"] },
  { Id: "presentations", Label: "Presentations", Hint: ".ppt .pptx .odp", Tokens: [".ppt", ".pptx", ".odp"] },
  { Id: "archives", Label: "Archives", Hint: ".zip .rar .7z .tar .gz", Tokens: [".zip", ".rar", ".7z", ".tar", ".gz"] },
  { Id: "code", Label: "Code", Hint: ".js .ts .tsx .py .c .cpp .h .java .rs .go .php .rb", Tokens: [".js", ".ts", ".tsx", ".py", ".c", ".cpp", ".h", ".java", ".rs", ".go", ".php", ".rb"] },
  { Id: "data", Label: "Data", Hint: ".json .xml .yaml .yml .sql .db", Tokens: [".json", ".xml", ".yaml", ".yml", ".sql", ".db"] },
  { Id: "ebooks", Label: "E-books", Hint: ".epub .mobi .azw3", Tokens: [".epub", ".mobi", ".azw3"] },
];

/** The multi-pick token field: a raw pattern input PLUS a picker menu (a tick list over the common items with a Clear-all action, and a custom-token add row) — Exclude and Extensions share one design. The tick state is a plain checkbox contract: a box with a tick means the group is in the field, an empty box means it is not — nothing else. */
export function MultiPickField({ value, items, allLabel, placeholder, ariaLabel, disabled, onCommit }: { value: string; items: PickItem[]; allLabel: string; placeholder: string; ariaLabel: string; disabled?: boolean; onCommit(next: string): void }) {
  // The current token list (case preserved; comparisons lowercase).
  const tokens = React.useMemo(() => SplitTokens(value), [value]);
  // The lowercased leaf set (the picked test reads every brace expansion).
  const leafSet = React.useMemo(() => new Set(tokens.flatMap((token) => TokenLeaves(token).map((leaf) => leaf.toLowerCase()))), [tokens]);
  // The picked state per item (every one of its tokens present).
  const picked = (item: PickItem) => item.Tokens.every((token) => leafSet.has(token.toLowerCase()));
  // The toggle write (on: add the missing tokens; off: strip the item's tokens out of the list).
  const toggleItem = (item: PickItem) => {
    let next = [...tokens];
    if (picked(item)) {
      item.Tokens.forEach((token) => { next = RemoveLeaf(next, token); });
    } else {
      item.Tokens.forEach((token) => {
        if (!next.some((entry) => entry.toLowerCase() === token.toLowerCase())) {
          next.push(token);
        }
      });
    }
    onCommit(next.join(","));
  };
  // The custom-token draft.
  const [customDraft, setCustomDraft] = React.useState("");
  // The custom add (a plain append — the raw pattern stays editable for globs and root:pattern forms).
  const addCustom = () => {
    const clean = customDraft.trim();
    if (!clean) {
      return;
    }
    if (!tokens.some((token) => token.toLowerCase() === clean.toLowerCase())) {
      onCommit([...tokens, clean].join(","));
    }
    setCustomDraft("");
  };
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <Input value={value} onChange={(event) => onCommit(event.target.value)} disabled={disabled} placeholder={placeholder} aria-label={ariaLabel} className="h-7 min-w-0 flex-1 text-xs" />
      <DropdownMenu>
        <DropdownMenuTrigger disabled={disabled} aria-label={`${ariaLabel} picker`} title={`Pick ${ariaLabel.toLowerCase()} from a list`} className="flex h-7 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[10px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)] disabled:opacity-40">
          <ListFilter className="size-3" aria-hidden="true" />
          <span className="tabular">{leafSet.size}</span>
          <ChevronDown className="size-3" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64 p-2">
          {/* The clear-all action — unticks EVERY listed group at once and keeps the list open, so one or two fresh picks follow immediately (custom tokens leave with them: the field empties, exactly what the entry says). */}
          <DropdownMenuItem onSelect={(event) => { event.preventDefault(); onCommit(""); }} title={allLabel} role="menuitem" aria-label="Clear all ticks">
            <Eraser className="size-3.5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate font-medium">Clear all</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="px-1 pb-1 pt-0">{items === EXCLUDE_ITEMS ? "Common exclusions — tick as many as you need (the list stays open)" : "Extension groups — tick as many as you need (the list stays open)"}</DropdownMenuLabel>
          <div className="max-h-56 overflow-y-auto">
            {items.map((item) => {
              // The picked state.
              const on = picked(item);
              return (
                <DropdownMenuItem key={item.Id} onSelect={(event) => { event.preventDefault(); toggleItem(item); }} title={item.Hint ?? item.Label} role="menuitemcheckbox" aria-checked={on}>
                  {/* The simple checkbox: a tick inside the box when the group is picked, an empty box when it is not — no fill, no color coding. */}
                  <span className={`flex size-4 shrink-0 items-center justify-center rounded-sm border ${on ? "border-[var(--primary)] text-[var(--primary)]" : "border-[var(--border)] text-transparent"}`} aria-hidden="true">
                    <svg viewBox="0 0 12 12" className="size-3" fill="none"><path d="M2.5 6.5L5 9l4.5-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </span>
                  <span className="min-w-0 flex-1 truncate">{item.Label}</span>
                </DropdownMenuItem>
              );
            })}
          </div>
          <DropdownMenuSeparator />
          <div className="flex items-center gap-1 px-1 pb-1">
            <Input value={customDraft} onChange={(event) => setCustomDraft(event.target.value)} onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") { event.preventDefault(); addCustom(); } }} placeholder="Add a custom entry…" aria-label={`Add a custom ${ariaLabel} entry`} className="h-7 min-w-0 flex-1 text-[11px]" />
            <button type="button" onClick={addCustom} disabled={!customDraft.trim()} className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-dashed px-1.5 text-[10px] text-[var(--text-muted)] hover:border-[var(--primary)] hover:text-[var(--primary)] disabled:opacity-40" title="Append the custom entry to the field">
              <Plus className="size-3" aria-hidden="true" /> Add
            </button>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** The debounced criteria writer (one store write per settled edit, not one per keystroke — PER FIELD: the old single timer dropped the previous field's pending patch whenever a second field changed within 250ms, visibly snapping the first input back). */
function useDebouncedCriteria(ide: ReturnType<typeof useIde>) {
  // The pending timers keyed by field (one debounce lane per criteria key).
  const timers = React.useRef(new Map<keyof ScanCriteria, ReturnType<typeof setTimeout>>());
  // The latest ide reference (the closure reads fresh actions).
  const ideRef = React.useRef(ide);
  ideRef.current = ide;
  // The unmount cleanup (the sidebar closing within the 250 ms window — Ctrl+B or focus mode — must not fire a criteria write from a dead surface).
  React.useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach((timer) => window.clearTimeout(timer));
      pending.clear();
    };
  }, []);
  return React.useCallback((patch: Partial<ScanCriteria>) => {
    (Object.keys(patch) as (keyof ScanCriteria)[]).forEach((key) => {
      const existing = timers.current.get(key);
      if (existing) {
        clearTimeout(existing);
      }
      timers.current.set(key, setTimeout(() => {
        ideRef.current.UpdateCriteria({ [key]: patch[key] } as Partial<ScanCriteria>);
        timers.current.delete(key);
      }, 250));
    });
  }, []);
}

/** The root picker (provider-aware: the FS-API picker on Chromium, the directory input on Firefox/Safari — the unified fs-compat path). Duplicate grants of the SAME folder name warn instead of silently double-scanning the tree. The whole pick → stage span carries the loading state: the OS dialog's enumeration of a huge folder previously showed NOTHING between the dialog closing and the root landing (the Add button looked dead while the browser walked a 500k-file tree). */
async function PickRoot(ide: ReturnType<typeof useIde>): Promise<void> {
  // The mid-session refusal (the picker carries the same contract the drop path carries — wait for the running session or cancel it first).
  if (IsScanning(ide.scan)) {
    ide.Toast("A scan session is running — wait until it completes or cancel the current session before granting a new folder.", "warning", "Session in progress");
    return;
  }
  // The loading window open (the spinner row shows from the click; the 300ms minimum holds fast picks visible too).
  const startedAt = Date.now();
  ide.SetRootLoading("Waiting for the folder picker — the files stage once the folder is chosen…");
  try {
    // The guarded folder pick (null on cancel).
    const grant = await PickFolder();
    if (!grant) {
      return;
    }
    // The staging label (the real name + the known count — the input grants count up front; a handle grant says “handle” and enumerates on the scan).
    ide.SetRootLoading(grant.Mode === "input" && grant.Count > 0 ? `Loading “${grant.Name}” — staging ${grant.Count.toLocaleString()} files…` : `Loading “${grant.Name}”…`);
    // The duplicate-name guard (the same folder granted twice enumerates the tree twice and reports its files twice).
    if (ide.roots.some((root) => root.Name === grant.Name)) {
      ide.Toast(`A root named “${grant.Name}” is already granted — the same folder scanned twice reports every duplicate twice. Grant a different folder, or remove the old root first.`, "warning", "Duplicate root");
      return;
    }
    ide.AddRoot(grant);
    // The input-mode note: the folder is staged in memory, so dispositions degrade to downloads.
    if (grant.Mode === "input") {
      ide.Toast(`Root “${grant.Name}” granted through the directory input. Scan fully works; Move/Trash/Delete need a Chromium browser (here they export copies + manifests instead).`, "info", "Root added (folder input)");
    }
  } finally {
    // The 300ms skeleton minimum (a fast grant still shows the spinner briefly — no flash).
    const remaining = 300 - (Date.now() - startedAt);
    if (remaining > 0) {
      await new Promise((resolve) => setTimeout(resolve, remaining));
    }
    ide.SetRootLoading(null);
  }
}

/** Grant one dropped root — exported for the workspace-wide drop target. Dropped DIRECTORIES resolve first (the real folder name on every provider, plus the absolute OS path inside the desktop shell); a drop with no directory stages its dropped FILES through the virtual-input path. The whole resolution carries the loading state (the entry walk of a Firefox-dropped tree and the staging of a huge Chromium drop both show the spinner row and disable the grant controls until the root lands). */
export async function GrantDrop(ide: ReturnType<typeof useIde>, event: React.DragEvent): Promise<void> {
  // The native drop suppression (the browser would otherwise open the folder).
  event.preventDefault();
  // The mid-session refusal (a drop while a scan runs would join a root the running pipeline never reads — the user waits for the session to complete or cancels it first).
  if (IsScanning(ide.scan)) {
    ide.Toast("A scan session is running — wait until it completes or cancel the current session before dropping new folders.", "warning", "Session in progress");
    return;
  }
  // The loading window open (the drop target's controls disable until the grant settles).
  const startedAt = Date.now();
  ide.SetRootLoading("Reading the dropped folders…");
  try {
    // The dropped DIRECTORIES (the handle grant on Chromium/Electron with the desktop OS-path stamp; the walked input grant on Firefox/Safari — the real name and the real relative structure on both).
    const dropped = await ResolveDroppedDirectories(event.dataTransfer);
    if (dropped.length) {
      // The duplicate-name guard (the picker path warns; the drop path silently double-enumerated the same folder and reported every duplicate twice).
      const duplicates = dropped.filter((grant) => ide.roots.some((root) => root.Name === grant.Name));
      const fresh = dropped.filter((grant) => !duplicates.some((duplicate) => duplicate.Name === grant.Name));
      fresh.forEach((grant) => {
        ide.AddRoot(grant);
      });
      if (duplicates.length) {
        ide.Toast(`${duplicates.length.toLocaleString()} dropped folder${duplicates.length === 1 ? " was" : "s were"} already granted by name — the scan would report their duplicates twice. Drop a different folder or remove the old root first.`, "warning", "Duplicate root");
      }
      if (fresh.length) {
        // The honest per-root close-out (the OS-path note names what the desktop build can do with the grant; the browser grant names its provider).
        fresh.forEach((grant) => {
          if (GetDesktopBridge() && grant.OsPath) {
            ide.Toast(`Granted the dropped folder “${grant.Name}”${grant.Mode === "input" ? ` — ${grant.Count.toLocaleString()} file${grant.Count === 1 ? "" : "s"} staged with their real paths` : " — its disk location is remembered; reveals, moves and restores work over it"}.`, "success", "Dropped root added");
          } else if (grant.Mode === "input") {
            ide.Toast(`Granted the dropped folder “${grant.Name}” — ${grant.Count.toLocaleString()} file${grant.Count === 1 ? "" : "s"} staged with their real relative paths.`, "success", "Dropped root added");
          } else {
            ide.Toast(`Granted the dropped folder “${grant.Name}”.`, "success", "Dropped root added");
          }
        });
      }
      return;
    }
    // The dropped FILES (no directory in the drop): the virtual input root — the name rides the first item's relative root segment or the "dropped-files" fallback.
    const staged = FilesFromDrop(event.dataTransfer);
    if (staged && staged.Entries.length) {
      const root = new GrantedRoot(staged.Name, null, "input");
      const collided = root.LoadFiles(staged.Entries);
      ide.AddRoot(root);
      ide.Toast(`Staged ${staged.Entries.length.toLocaleString()} dropped file${staged.Entries.length === 1 ? "" : "s"} under the virtual root “${staged.Name}”.`, "success", "Dropped files staged");
      if (collided > 0) {
        ide.Toast(`${collided.toLocaleString()} dropped file${collided === 1 ? " shares a path" : "s share a path"} with another dropped folder — they were staged under a disambiguated “(2)” path instead of overwriting each other.`, "warning", "Path collisions staged");
      }
    }
  } finally {
    // The 300ms skeleton minimum (the same flash-free contract the picker path carries).
    const remaining = 300 - (Date.now() - startedAt);
    if (remaining > 0) {
      await new Promise((resolve) => setTimeout(resolve, remaining));
    }
    ide.SetRootLoading(null);
  }
}

/** The inline criteria diagnostics: the size-bound and extension-parse warnings surface in the sidebar the moment they appear (the Run gate never surprises). */
function CriteriaDiagnostics() {
  // The state + actions.
  const ide = useIde();
  // The compiled diagnostics (memoized over the criteria).
  const diagnostics = React.useMemo(() => {
    const compiled = Scanner.BuildFilters(ide.criteria);
    const notes: string[] = [];
    if (compiled.SizeDiagnostics.Min) {
      notes.push(compiled.SizeDiagnostics.Min);
    }
    if (compiled.SizeDiagnostics.Max) {
      notes.push(compiled.SizeDiagnostics.Max);
    }
    if (compiled.ExtsDropped) {
      notes.push("Some extension tokens were invalid and dropped.");
    }
    return notes;
  }, [ide.criteria]);
  if (!diagnostics.length) {
    return null;
  }
  return (
    <div className="mb-1.5 rounded border border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_8%,transparent)] px-2 py-1.5 text-[10px] leading-relaxed text-[var(--warning)]" role="alert">
      {diagnostics.map((note) => (
        <div key={note}>⚠ {note}</div>
 ))}
    </div>
 );
}

/** The sidebar scan column: roots, criteria, the run controls. */
export function ScanView() {
  // The state + actions.
  const ide = useIde();
  // The modal host (the discard-checkpoint confirmation).
  const modals = useModals();
  // The debounced criteria writer.
  const writeCriteria = useDebouncedCriteria(ide);
  // The scanning flag (the run button contract).
  const scanning = IsScanning(ide.scan);
  // The preset-name draft (the save-prompt input).
  const [presetDraft, setPresetDraft] = React.useState("");
  return (
    <div className="dupexam-scroll h-full text-xs" data-tutorial="scan">
      {/* The locked banner: criteria and roots are read-only while a scan runs. */}
      {scanning && (
        <div className="mx-3 mt-2 rounded border border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_8%,transparent)] px-2.5 py-2 text-[11px] leading-relaxed">
          A scan is in flight — the roots and criteria on this sidebar are locked for this run. Edits apply from the next scan.
        </div>
 )}
      {/* The session-restore offers (input roots saved by previous sessions — one-click re-grant). Each chip WRAPS its file path to the sidebar's width (break-all + max-w-full on the name) instead of overflowing the sidebar — long saved paths fold onto as many lines as they need. */}
      {ide.sessionRootNames.length > 0 && ide.roots.length === 0 && !scanning && (
        <div className="mx-3 mt-2 rounded border border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_8%,transparent)] px-2.5 py-2 text-[11px]">
          <div className="mb-1 font-medium">Saved grants from your last session:</div>
          <div className="flex flex-wrap gap-1.5">
            {ide.sessionRootNames.map((name) => (
              <span key={name} className="flex max-w-full min-w-0 flex-wrap items-start gap-1 rounded border bg-[var(--surface)] px-1.5 py-0.5">
                <button type="button" onClick={() => void ide.RestoreSessionRoot(name)} className="min-w-0 max-w-full break-all text-left font-mono text-[10px] leading-relaxed text-[var(--primary)] hover:underline" title={`Restore the saved grant for ${name}`}>
                  {name}
                </button>
                <button type="button" onClick={() => void ide.ClearSessionRoot(name)} aria-label={`Forget the saved grant for ${name}`} className="shrink-0 text-[10px] text-[var(--text-muted)] hover:text-[var(--danger)]">
                  ✕
                </button>
              </span>
 ))}
          </div>
        </div>
 )}
      {/* The resumable-checkpoint offer (the enumerated tree from an interrupted scan — one click reloads it without re-walking). Offered ONLY while every checkpoint root is still reachable: granted now, or restorable from a saved session snapshot — an unreachable checkpoint is a dead resume and never surfaces. */}
      {ide.checkpoint && !scanning && ide.files.length === 0 && CheckpointRootsAccessible(ide.checkpoint.RootNames, ide.roots, ide.sessionRootNames) && (
        <div className="mx-3 mt-2 rounded border border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_8%,transparent)] px-2.5 py-2 text-[11px] leading-relaxed">
          <div className="mb-1 font-medium">A scan checkpoint is saved ({ide.checkpoint.FileCount.toLocaleString()} files over {ide.checkpoint.RootNames.length.toLocaleString()} root{ide.checkpoint.RootNames.length === 1 ? "" : "s"}).</div>
          {/* The stage cursor (a mid-stage checkpoint names its exact progress — the incremental resume offset, not just the stage id). */}
          {ide.checkpoint.Stage.includes("@") && <div className="mb-1 text-[var(--text-muted)]">Interrupted mid-stage: {ide.checkpoint.Stage.split("@")[0]} — {Number(ide.checkpoint.Stage.split("@")[1]).toLocaleString()} items were already settled; the resume skips them.</div>}
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => void ide.ResumeCheckpoint()} className="rounded border border-[var(--primary)] px-2 py-0.5 font-medium text-[var(--primary)] hover:bg-[color-mix(in_srgb,var(--primary)_10%,transparent)]">
              Load the checkpoint
            </button>
            <button type="button" onClick={() => { void (async () => { const sure = await modals.Confirm("Discard the checkpoint?", "The saved enumeration tree is deleted — an interrupted scan re-walks the folders from scratch on the next run. This cannot be undone.", { confirmLabel: "Discard", destructive: true }); if (sure) { void ide.DiscardCheckpoint(); } })(); }} title="Discard the saved enumeration checkpoint — a confirmation opens first" className="rounded border px-2 py-0.5 text-[var(--text-muted)] hover:text-[var(--danger)]">
              Discard
            </button>
          </div>
        </div>
      )}
      {/* The roots section (provider-aware: the add button follows the unified grant capability). */}
      <Section title={UseString("sidebar.roots")} actions={
        <span className="flex items-center gap-1">
          <Button variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={() => ide.roots.forEach((_, idx) => void ide.RefreshRoot(idx))} disabled={ide.roots.length === 0 || scanning || ide.rootLoading !== null} title="Re-enumerate every granted root without re-granting (the file counts refresh)">
            <RotateCw className="mr-0.5 size-3" aria-hidden="true" /> Refresh
          </Button>
          <Button variant="outline" size="sm" className="h-6 px-2 text-[11px] hover:border-[var(--danger)] hover:text-[var(--danger)]" onClick={() => ide.ClearAllRoots()} disabled={ide.roots.length === 0 || scanning || ide.rootLoading !== null} title="Remove every granted root at once (a confirmation covers the scanned results that leave with them)">
            <Eraser className="mr-0.5 size-3" aria-hidden="true" /> Clear
          </Button>
          <Button variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={() => void PickRoot(ide)} disabled={!ide.canGrantFolders || scanning || ide.rootLoading !== null} title={ide.rootLoading !== null ? "A folder is still loading — the grant controls unlock when it lands" : ide.canGrantFolders ? (ide.hasFsAccess ? "Grant a folder through the File System Access API" : "Grant a folder through the browser's folder picker (directory input)") : "This browser cannot grant folders"}>
            {ide.rootLoading !== null ? <Loader2 className="mr-0.5 size-3 animate-spin" aria-hidden="true" /> : <Plus className="mr-0.5 size-3" aria-hidden="true" />} {UseString("sidebar.addRoot")}
          </Button>
        </span>
      }>
        <div className="space-y-1.5">
          {/* The folder-loading row (the pick → stage span of a folder grant — the OS dialog's enumeration of a huge tree previously showed nothing while the Add button sat idle). */}
          {ide.rootLoading !== null && (
            <div role="status" aria-live="polite" className="flex items-center gap-2 rounded border border-[color-mix(in_srgb,var(--primary)_45%,transparent)] bg-[color-mix(in_srgb,var(--primary)_8%,transparent)] px-2.5 py-2 text-[11px]">
              <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
              <span className="min-w-0 flex-1">{ide.rootLoading}</span>
            </div>
          )}
          {ide.roots.map((root, idx) => (
            <ContextMenu key={root.Name}>
              <ContextMenuTrigger asChild>
                <div className="flex items-center gap-2 rounded border bg-[var(--bg)] px-2 py-1.5">
                  <span className="text-[var(--primary)]">📁</span>
                  <span className="min-w-0 flex-1 truncate font-medium" title={root.Name}>{root.Name}</span>
                  {/* The per-root dashboard chip (the root's file count + wasted share; a click filters the Results to this root). */}
                  <button type="button" onClick={() => ide.UpdateFilter({ Root: root.Name })} className="shrink-0 rounded bg-[var(--surface-hover)] px-1.5 py-0.5 text-[10px] tabular text-[var(--text-muted)] hover:text-[var(--text)]" title={`Filter the results to ${root.Name} — ${root.FileCount > 0 ? `${root.FileCount.toLocaleString()} staged files` : "counted on the next scan"}`} aria-label={`Filter results to root ${root.Name}`}>
                    {root.FileCount > 0 ? `${root.FileCount.toLocaleString()} files` : "—"}
                  </button>
                  {/* The provider tag: how this root was granted (handle vs directory input). */}
                  <span className="shrink-0 text-[10px] text-[var(--text-muted)]" title={root.Mode === "fsapi" ? "Granted through the File System Access API (full read/write)" : "Granted through the directory input (read-only: dispositions export copies)"}>{root.Mode === "fsapi" ? "handle" : "input"}</span>
                  {/* The per-root refresh (re-enumerate this one root without re-granting). */}
                  <button type="button" onClick={() => void ide.RefreshRoot(idx)} aria-label={`Re-enumerate the root ${root.Name}`} disabled={scanning || ide.rootLoading !== null} className="shrink-0 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--primary)] disabled:opacity-40" title="Re-enumerate this root without re-granting (the file count refreshes)">
                    <RotateCw className="size-3" aria-hidden="true" />
                  </button>
                  <button type="button" onClick={() => ide.RemoveRoot(idx)} aria-label={`Remove root ${root.Name}`} disabled={scanning} className="shrink-0 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--danger)] disabled:opacity-40">
                    <span aria-hidden="true">✕</span>
                  </button>
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuLabel className="max-w-56 truncate normal-case">{root.Name} · {root.Mode === "fsapi" ? "handle grant" : "directory input"}</ContextMenuLabel>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => void ide.CopyToClipboard(root.Name, "other")}>
                  <ClipboardCopy className="size-4" /> Copy the root name
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => ide.UpdateFilter({ Root: root.Name })} title="The results table narrows to this root's paths">
                  <Play className="size-4" /> Filter results to this root
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => void PickRoot(ide)} disabled={scanning || ide.rootLoading !== null}>
                  <FolderPlus className="size-4" /> Grant another folder…
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => ide.RunScan()} disabled={scanning || ide.roots.length === 0 || ide.rootLoading !== null} title={ide.rootLoading !== null ? "A folder is still loading — the scan unlocks when it lands" : ide.roots.length === 0 ? "Grant a folder root first" : "Scan the granted roots"}>
                  <Play className="size-4" /> Scan the granted roots
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => ide.ReorderRoots(idx, Math.max(0, idx - 1))} disabled={scanning || idx === 0} title="The Keep-priority-folder strategy keeps the copy inside the FIRST granted root — the order is the priority">
                  <ArrowUp className="size-4" /> Raise the priority
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => ide.ReorderRoots(idx, Math.min(ide.roots.length - 1, idx + 1))} disabled={scanning || idx === ide.roots.length - 1} title="Lower this root below its siblings in the priority order">
                  <ArrowDown className="size-4" /> Lower the priority
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => { const already = ide.criteria.Exclude.split(",").map((token) => token.trim()).filter(Boolean).includes(root.Name); if (already) { ide.Toast(`${root.Name} is already in the exclude pattern — nothing to add.`, "info", "Already excluded"); return; } ide.UpdateCriteria({ Exclude: `${ide.criteria.Exclude ? `${ide.criteria.Exclude},` : ""}${root.Name}` }); }} disabled={scanning} title={`Adds ${root.Name} to the exclude pattern — the next scan skips the whole root (and any same-named folder under other roots)`}>
                  <FolderPlus className="size-4" /> Exclude this root next scan
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => ide.RemoveRoot(idx)} variant="destructive" disabled={scanning} title={scanning ? "Locked while a scan runs" : undefined}>
                  <Trash2 className="size-4" /> Remove this root
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
 ))}
          {/* The empty-root hint (a granted root that yields nothing points at the filters that excluded it). */}
          {ide.roots.length > 0 && ide.scan.Phase === "done" && ide.files.length === 0 && (
            <div className="rounded border border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_8%,transparent)] p-2 text-[11px] leading-relaxed">
              The scan enumerated <strong>zero files</strong> — the roots were granted but every file was excluded. Check the Min size / Extensions / Exclude / Skip-hidden criteria below: a Min size above every file's size, an extension allow-list without the folder's types, or Skip-hidden pruning the whole tree all produce an empty result.
            </div>
 )}
          {ide.roots.length === 0 && <div className="rounded border border-dashed p-3 text-center text-[11px] text-[var(--text-muted)]">No roots yet — grant a folder to enable scanning.</div>}
          {/* The drag-and-drop grant target (anywhere over the roots list — inert while a folder grant is already loading, so a second drop cannot race the running grant). */}
          <div
            className={`mt-1 rounded border border-dashed p-2.5 text-center text-[11px] ${ide.rootLoading !== null ? "pointer-events-none opacity-50" : "text-[var(--text-muted)]"}`}
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }}
            onDrop={(event) => void GrantDrop(ide, event)}
            title={ide.rootLoading !== null ? "A folder is still loading — drop again once it lands" : "Drop one or more folders here to grant them as scan roots"}
          >
            {ide.rootLoading !== null ? <Loader2 className="mx-auto mb-0.5 size-3.5 animate-spin" aria-hidden="true" /> : <FolderPlus className="mx-auto mb-0.5 size-3.5 opacity-60" aria-hidden="true" />}
            {ide.rootLoading !== null ? "Loading the folder — the drop target unlocks when it lands" : UseString("sidebar.dropRoots")}
          </div>
          {/* The degraded-provider notice (kept at the BOTTOM of the roots block so the root list and the drop target lead): the FS API is missing, but the directory input still grants real folders — only the WRITE dispositions degrade. */}
          {!ide.hasFsAccess && (
            <div className="mt-2 rounded border border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-2.5 py-2 text-[11px] leading-relaxed">
              <span className="font-semibold">Limited write access in this browser.</span> The File System Access API is unavailable (Firefox), so folder grants use the browser's directory input instead — scans, hashing and verification work unchanged. Moving, trashing and deleting need the API, so on this browser those dispositions export file copies and recovery manifests instead of modifying the source folder.
            </div>
          )}
        </div>
      </Section>
      {/* The presets section (named criteria + root-name sets, saved in localStorage — save/apply/delete). */}
      <Section title={UseString("sidebar.presets")}>
        <div className="flex flex-wrap items-center gap-1.5">
          {ide.presets.map((preset) => (
            <span key={preset.Id} className="flex items-center gap-1 rounded border bg-[var(--bg)] px-1.5 py-0.5">
              <button type="button" onClick={() => ide.ApplyPreset(preset.Id)} className="text-[10px] hover:text-[var(--primary)]" title={`Apply the criteria of “${preset.Label}” (${preset.RootNames.length} roots named)`}>
                {preset.Label}
              </button>
              <button type="button" onClick={() => ide.DeletePreset(preset.Id)} aria-label={`Delete the preset ${preset.Label}`} className="text-[10px] text-[var(--text-muted)] hover:text-[var(--danger)]">
                ✕
              </button>
            </span>
 ))}
          {ide.presets.length === 0 && <span className="text-[10px] text-[var(--text-muted)]">None saved yet.</span>}
        </div>
        <div className="mt-1 flex items-center gap-1.5">
          <Input value={presetDraft} onChange={(event) => setPresetDraft(event.target.value)} placeholder="Name this scan setup…" className="h-7 flex-1 text-[11px]" aria-label="Preset name" disabled={scanning} />
          <Button variant="outline" size="sm" className="h-6 px-2 text-[10px]" disabled={!presetDraft.trim() || scanning} onClick={() => { if (ide.SavePreset(presetDraft.trim())) { setPresetDraft(""); } }}>
            Save preset
          </Button>
        </div>
      </Section>
      {/* The criteria section. */}
      <Section title={UseString("sidebar.criteria")} dataTutorial="criteria">
        {/* The inline bounds diagnostics (the invalid size input surfaces HERE — the Run button's gate no longer surprises). */}
        <CriteriaDiagnostics />
        <Field icon={Ruler} label={UseString("sidebar.minSize")} hint="Files below this size are skipped" help="Files smaller than this are skipped before any byte is read. Type the amount and pick the unit; 0 B scans every size. A larger bound scans fewer files and finishes faster.">
          <SizeField value={ide.criteria.MinSize} disabled={scanning} ariaLabel="Minimum size" onCommit={(next) => writeCriteria({ MinSize: next })} />
        </Field>
        <Field icon={Scale} label={UseString("sidebar.maxSize")} hint="Files above this size are skipped; the no-cap unit means unbounded" help="Files larger than this are skipped; the no-cap unit means no maximum. Combine with Min size to bound a band (for example 1 MB to 100 MB) so only that slice of the tree scans.">
          <SizeField value={ide.criteria.MaxSize} allowNoCap disabled={scanning} ariaLabel="Maximum size" onCommit={(next) => writeCriteria({ MaxSize: next })} />
        </Field>
        <Field icon={Package} label={UseString("sidebar.extensions")} hint="Comma list or the picker menu; empty = all extensions" help="An allow-list of extensions: pick whole groups from the list menu (Images, Videos, Documents…) or add your own; empty matches every file. Matching is case-insensitive and the leading dot is optional (.jpg equals jpg). Unrecognized tokens are dropped with a warning under the field.">
          <MultiPickField value={ide.criteria.Exts} items={EXTENSION_ITEMS} allLabel="Clears every extension tick — the scan keeps every file type" placeholder=".pdf, .png" ariaLabel="Extensions" disabled={scanning} onCommit={(next) => writeCriteria({ Exts: next })} />
        </Field>
        <Field icon={FileX2} label={UseString("sidebar.exclude")} hint="Glob-style patterns for paths to skip; root:pattern targets one root" help="Paths to skip — tick the common targets from the list menu (node_modules, .git, caches, build output…) or add custom glob patterns; braces and * wildcards work ({node_modules,.git}). A plain name matches a whole folder or file name, and naming a granted root skips that whole root. Prefix with a root name to scope the pattern to one root (photos:*.tmp). Excluded subtrees are pruned before enumeration, so they are never walked at all.">
          <MultiPickField value={ide.criteria.Exclude} items={EXCLUDE_ITEMS} allLabel="Clears every exclusion tick — the scan skips nothing" placeholder="{node_modules,.git}" ariaLabel="Exclude patterns" disabled={scanning} onCommit={(next) => writeCriteria({ Exclude: next })} />
        </Field>
        <Field icon={FileSearch} label={UseString("sidebar.includes")} hint="Glob-style pattern for paths to keep (empty = everything); root:pattern targets one root" help="Glob patterns for paths to KEEP — empty keeps everything. A file must match an include pattern (when set) AND not match the exclude patterns. The rootName:pattern form scopes an include to one root (src:*.png).">
          <Input value={ide.criteria.Includes} onChange={(event) => writeCriteria({ Includes: event.target.value })} disabled={scanning} placeholder="*.jpg, src:*.png" className="h-7 w-full text-xs" />
        </Field>
        <Field icon={EyeOff} label={UseString("sidebar.skipHidden")} hint="Skip dot-prefixed file names" help="Skips dot-prefixed names such as .DS_Store and .git internals. On by default because hidden files are usually system metadata that bloats the scan.">
          <Switch checked={ide.criteria.SkipHidden} onCheckedChange={(checked) => writeCriteria({ SkipHidden: checked })} disabled={scanning} />
        </Field>
        <Field icon={Eraser} label={UseString("sidebar.skipZero")} hint="Skip empty files" help="Skips empty files. Two zero-byte files are byte-identical, so leave this off only when empty-file duplicates genuinely matter to you.">
          <Switch checked={ide.criteria.SkipZero} onCheckedChange={(checked) => writeCriteria({ SkipZero: checked })} disabled={scanning} />
        </Field>
        <Field icon={Sparkles} label={UseString("sidebar.similar")} hint="Score near-duplicate pairs after exact grouping" help="After the exact grouping, scores near-duplicate pairs 0 to 100 from name similarity, size, modification time and — for images — a perceptual hash. Costs extra scan time; the scored pairs land in the results as Similar groups.">
          <Switch checked={ide.criteria.Similar} onCheckedChange={(checked) => writeCriteria({ Similar: checked })} disabled={scanning} />
        </Field>
        {ide.criteria.Similar && (
          <>
            <Field icon={Gauge} label={UseString("sidebar.minScore")} hint="Pairs scoring below this are dropped (0-100 points) — the scan clamps empty/out-of-range input to the 0-100 window" help="Similar pairs scoring below this floor are dropped outright (0 to 100 points). A higher floor keeps only the confident pairs and shortens the similar pass.">
              <div className="flex items-center gap-1.5">
                <Input type="number" min={0} max={100} value={Number.isFinite(ide.criteria.ScoreMin) ? ide.criteria.ScoreMin : ""} onChange={(event) => writeCriteria({ ScoreMin: event.target.value === "" ? NaN : Math.max(0, Math.min(100, Number(event.target.value))) })} disabled={scanning} className="h-7 w-20 text-xs" aria-label="The minimum similar score in points" />
                <span className="shrink-0 text-[10px] tabular text-[var(--text-muted)]" title="The score scale runs 0 to 100 points">/ 100 pts</span>
              </div>
            </Field>
            <Field icon={CalendarRange} label={UseString("sidebar.timeHorizon")} hint="The similar-matching time window in days (two files modified within this window score higher on time)" help="Two members modified within this many days score higher on the time component of the similar score (1 to 3650 days). Narrow horizons suit working copies; wide horizons suit archived libraries.">
              <div className="flex items-center gap-1.5">
                <Input type="number" min={1} max={3650} value={Number.isFinite(ide.criteria.TimeHorizon) ? ide.criteria.TimeHorizon : ""} onChange={(event) => writeCriteria({ TimeHorizon: event.target.value === "" ? 180 : Math.max(1, Math.min(3650, Number(event.target.value))) })} disabled={scanning} className="h-7 w-20 text-xs" aria-label="The time-similarity horizon in days" />
                <span className="shrink-0 text-[10px] tabular text-[var(--text-muted)]" title="The window is measured in days (1 to 3650)">days</span>
              </div>
            </Field>
          </>
 )}
        <Field icon={ScanSearch} label={UseString("sidebar.verifyBytes")} hint="Byte-compare the full contents of exact groups before reporting (slower, exact)" help={"Reads every byte of each exact-group member and compares the members pair-by-pair in 1 MB chunks — no digest at all, the raw bytes are compared, so it catches astronomically unlikely digest collisions at the cost of a full extra read.\nThe digest algorithms that grouped these members first (Settings ▸ Performance picks the quick one):\n• SHA-256 — recommended (the default). Conservative speed: native crypto up to the native-hash limit, WASM-streamed above it; the recovery-manifest integrity contract.\n• xxHash64 — fastest. Several times the throughput on huge trees (the WASM quick path); non-cryptographic — only xxHash64-identical sets ever reach the confirming SHA-256."}>
          <Switch checked={ide.criteria.VerifyBytes} onCheckedChange={(checked) => writeCriteria({ VerifyBytes: checked })} disabled={scanning} />
        </Field>
      </Section>
      {/* The run section. */}
      <Section title={UseString("sidebar.run")} dataTutorial="run-controls">
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" className="h-7 text-xs" onClick={() => ide.RunScan()} disabled={scanning || ide.roots.length === 0 || ide.rootLoading !== null} title={ide.rootLoading !== null ? "A folder is still loading — the scan unlocks when it lands" : ide.roots.length === 0 ? "Grant a folder root first" : scanning ? "A scan is already running" : "Scan the granted roots"}>
            Scan {ide.roots.length} root{ide.roots.length === 1 ? "" : "s"}
          </Button>
          {/* The diff-criteria re-run: only the FILTER fields changed since the last scan — re-apply them over the hashed tree without re-reading a byte. */}
          {ide.filterOnlyDiff && ide.files.length > 0 && !scanning && (
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => ide.RerunFiltered()} title="Only the filter fields changed since the last scan — the re-run regroups the hashed tree without re-hashing">
              {UseString("sidebar.rerun")}
            </Button>
 )}
          {scanning && ide.scan.Paused && <Button variant="outline" size="sm" className="h-7 text-xs" title="Resume the paused scan — the pipeline continues exactly where it parked" onClick={() => ide.ResumeScan()}>Resume</Button>}
          {scanning && !ide.scan.Paused && <Button variant="outline" size="sm" className="h-7 text-xs" title="Pause the scan at the next item — the checkpoint keeps everything done so far" onClick={() => ide.PauseScan()}>Pause</Button>}
          {scanning && <Button variant="destructive" size="sm" className="h-7 text-xs" title="A confirmation opens first — the checkpoint keeps the walk" onClick={() => RequestScanCancel(ide)}>Cancel</Button>}
        </div>
        <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--text-muted)]">Every file is read from the granted roots on this machine. Nothing is uploaded; no synthetic data exists in this app.</p>
      </Section>
    </div>
 );
}

/** The web-build desktop recommendation (the Scan tab's honest hint): a browser session names the desktop shell's advantages and links the releases. The desktop build's preload bridge (window.dupexamDesktop) suppresses the card entirely; the probe settles after mount so the server render never mismatches the hydrated tree. */
function DesktopRecommendation() {
  // The web-only flag (the preload bridge exists only inside the Electron shell).
  const [webOnly, setWebOnly] = React.useState(false);
  React.useEffect(() => {
    setWebOnly(GetDesktopBridge() === null);
  }, []);
  if (!webOnly) {
    return null;
  }
  return (
    <div className="mt-4 flex flex-col gap-2 rounded border border-[var(--primary)]/40 bg-[color-mix(in_srgb,var(--primary)_6%,transparent)] p-3 sm:flex-row sm:items-center" role="note" aria-label="The desktop app recommendation">
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Monitor className="mt-0.5 size-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
        <div className="min-w-0">
          <div className="text-xs font-semibold">DupeXam also runs as a desktop app</div>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-muted)]">Scans are identical in this browser, but the desktop shell adds the OS trash (the Recycle Bin, Finder, the Linux trash), reveal-in-folder through the OS file manager, and native file paths — no permission re-prompts between sessions.</p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 pl-7 sm:pl-0">
        <a href={APP_LINKS.Releases} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--primary)]/50 bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] px-3 py-1.5 text-[11px] font-semibold text-[var(--text)] transition-colors hover:bg-[color-mix(in_srgb,var(--primary)_22%,transparent)]" title="The desktop installers for Windows, macOS and Linux — every release carries its SHA-256 checksums">
          Get the desktop app
          <ExternalLink className="size-3" aria-hidden="true" />
        </a>
        <a href={`${APP_LINKS.Releases}/latest`} target="_blank" rel="noopener noreferrer" className="text-[11px] font-medium text-[var(--primary)] underline-offset-2 hover:underline" title="The latest published release page">
          Latest release
        </a>
      </div>
    </div>
  );
}

/** The scan-statistics card visibility preferences (the Scan tab's hide/show toggles, persisted per install). */
interface ScanStatsVisibility {
  /** The master switch (the whole statistics grid). */
  Master: boolean;
  /** The pipeline stage tracker strip. */
  Stages: boolean;
  /** The enumeration card. */
  Enumeration: boolean;
  /** The hash pipeline card. */
  Hashing: boolean;
  /** The duplicates card. */
  Duplicates: boolean;
  /** The CPU hardware card (cores, memory, lanes, the governor). */
  HardwareCpu: boolean;
  /** The GPU accelerator card (probe, label, jobs served, the share). */
  HardwareGpu: boolean;
  /** The time card. */
  Time: boolean;
  /** The digest-cache card. */
  Cache: boolean;
  /** The performance graphs row. */
  Graphs: boolean;
}

/** The localStorage key for the visibility preferences. */
const SCAN_STATS_KEY = "dupexam.scanstats.v3";

/** The defaults (every section visible). */
function DefaultScanStatsVisibility(): ScanStatsVisibility {
  return { Master: true, Stages: true, Enumeration: true, Hashing: true, Duplicates: true, HardwareCpu: true, HardwareGpu: true, Time: true, Cache: true, Graphs: true };
}

/** Load the persisted visibility preferences (the defaults when storage is unavailable or the key is absent; a v1/v2 payload upgrades to v3 with the split hardware cards on). */
function LoadScanStatsVisibility(): ScanStatsVisibility {
  try {
    const raw = localStorage.getItem(SCAN_STATS_KEY);
    if (!raw) {
      return DefaultScanStatsVisibility();
    }
    const parsed = JSON.parse(raw) as Partial<ScanStatsVisibility> & { Hardware?: boolean };
    const upgraded = { ...DefaultScanStatsVisibility(), ...(parsed && typeof parsed === "object" ? parsed : {}) };
    // The v2 → v3 upgrade: the single Hardware flag becomes the two split cards (CPU + GPU) — a returning install keeps its hardware visibility.
    if (parsed && typeof parsed === "object" && "Hardware" in parsed && !("HardwareCpu" in parsed)) {
      upgraded.HardwareCpu = Boolean(parsed.Hardware);
      upgraded.HardwareGpu = Boolean(parsed.Hardware);
    }
    return upgraded;
  } catch {
    return DefaultScanStatsVisibility();
  }
}

/** Persist the visibility preferences (best-effort — a quota failure keeps them session-only). */
function SaveScanStatsVisibility(next: ScanStatsVisibility): void {
  try {
    localStorage.setItem(SCAN_STATS_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable — the toggles stay session-only.
  }
}

/** The cancel-with-confirmation entry point — every Cancel affordance (the sidebar, the live surface, the File menu, the command palette) routes through here so a stray click never kills a running scan. */
export function RequestScanCancel(ide: ReturnType<typeof useIde>): void {
  void import("@/components/dupexam/dialog-host").then(({ GetModalApi }) => GetModalApi().Confirm("Cancel the scan", `Stop the running scan? The ${ide.scan.FilesSeen.toLocaleString()} file${ide.scan.FilesSeen === 1 ? "" : "s"} seen so far park at the current stage — the saved checkpoint lets the next scan resume without re-walking the tree.`, { destructive: true, confirmLabel: "Cancel the scan" })).then((confirmed) => {
    if (confirmed) {
      ide.CancelScan();
    }
  });
}

/** The pipeline stage ids in runner order (the verify and similar chips render only when their criteria armed them). */
const SCAN_STAGE_IDS = ["enumerate", "quick", "full", "grouping", "verify", "similar"] as const;

/** The stage strip chip labels. */
const SCAN_STAGE_LABELS: Record<(typeof SCAN_STAGE_IDS)[number], string> = { enumerate: "Enumerate", quick: "Quick hash", full: "Full SHA-256 (confirm)", grouping: "Grouping", verify: "Verify", similar: "Similar" };

/** One mini progress bar (a stage's done/total share — the same animated fill the main bar carries). */
function MiniBar({ done, total }: { done: number; total: number }) {
  // The clamped ratio.
  const ratio = total > 0 ? Math.min(1, done / total) : 0;
  return (
    <div className="h-1 overflow-hidden rounded bg-[var(--surface-hover)]" role="presentation">
      <div className={`h-full bg-[var(--primary)] transition-[width] duration-200 ${done > 0 && done < total ? "dupexam-scan-shimmer" : ""}`} style={{ width: `${Math.round(ratio * 100)}%` }} />
    </div>
  );
}

/** One labeled numeric row inside a statistics card. */
function StatRow({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2" title={title}>
      <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">{label}</span>
      <span className="tabular text-xs font-medium">{value}</span>
    </div>
  );
}

/** One statistics card frame (the bordered grid cell). */
function StatCard({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded border bg-[var(--surface)] p-2.5">
      <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
        {icon}
        {title}
      </div>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

/** One section toggle chip (the hide/show affordance — the chips stay visible so a hidden card is one click away). */
function StatChip({ label, on, onToggle }: { label: string; on: boolean; onToggle(next: boolean): void }) {
  return (
    <button type="button" aria-pressed={on} onClick={() => onToggle(!on)} title={on ? `Hide the ${label} card (the chip stays for the re-show)` : `Show the ${label} card`} className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors ${on ? "border-[var(--primary)]/50 bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] text-[var(--text)]" : "border-dashed text-[var(--text-muted)] hover:text-[var(--text)]"}`}>
      {label}
    </button>
  );
}

/** The stage ETA text (a stage with a measurable done/total pair reports its own remaining estimate; the others stay "—" until measurable). */
function StageEtaLabel(done: number, total: number, stageElapsedMs: number): string {
  const share = total > 0 ? done / total : 0;
  if (done > 0 && total > 0 && share >= 0.05 && stageElapsedMs > 1200) {
    return `~${FormatDurationMs((stageElapsedMs / share) - stageElapsedMs)} left`;
  }
  return "—";
}

/** One throughput sample (the sparkline's per-second reading: the active stage's items per second, the bytes per second the hash stages read, the live worker-lane allocation, the GPU dispatches per second, and the digest-memo hits served per second). */
interface RateSample {
  /** The sampled second's items per second. */
  Items: number;
  /** The sampled second's read bytes (the BytesHashed delta). */
  Bytes: number;
  /** The sampled second's live lane allocation (the governor's ramp, or the pinned count). */
  Lanes: number;
  /** The sampled second's GPU dispatches (the GpuJobsServed delta — zero bars on a CPU-only or cache-served window are an honest idle). */
  Gpu: number;
  /** The sampled second's digest-memo hits (the MemoHits delta — the cache-served rate, the chart that proves a re-scan never re-reads). */
  Memo: number;
}

/** The throughput sparkline (the last minute of the active stage's rate as a bar chart — the shape of the scan: the warm-up ramp, the steady plateau, the big-file dips). An SVG of percentage-height bars, no canvas, no chart library. */
function RateSparkline({ samples }: { samples: RateSample[] }) {
  // The empty window (fewer than two samples — the sparkline waits for a shape to exist).
  if (samples.length < 2) {
    return <div className="h-8 rounded border border-dashed" aria-hidden />;
  }
  // The scale (the tallest sample owns the full height; a flat-zero window still draws the baseline).
  const peak = Math.max(1, ...samples.map((sample) => sample.Items));
  return (
    <div className="flex h-8 items-end gap-px rounded border bg-[var(--surface-hover)] p-px" role="img" aria-label={`The stage rate over the last ${samples.length} seconds — peak ${Math.round(peak).toLocaleString()} items per second`} title={`The active stage's items/s, one bar per second · peak ${Math.round(peak).toLocaleString()}`}>
      {samples.map((sample, index) => (
        <div key={index} className="min-w-0 flex-1 rounded-sm bg-[var(--primary)] opacity-80" style={{ height: `${Math.max(3, Math.round((sample.Items / peak) * 100))}%` }} />
      ))}
    </div>
  );
}

/** The read-rate sparkline (the bytes-per-second twin — the sampled windows, the fast and full reads and the verify pairs, one bar per second). */
function BytesSparkline({ samples }: { samples: RateSample[] }) {
  // The empty window (fewer than two samples).
  if (samples.length < 2) {
    return <div className="h-8 rounded border border-dashed" aria-hidden />;
  }
  // The scale (the tallest byte sample owns the full height).
  const peak = Math.max(1, ...samples.map((sample) => sample.Bytes));
  return (
    <div className="flex h-8 items-end gap-px rounded border bg-[var(--surface-hover)] p-px" role="img" aria-label={`The read rate over the last ${samples.length} seconds — peak ${(peak / (1024 * 1024)).toFixed(1)} MiB per second`} title={`The hash and verify stages' read rate, one bar per second · peak ${(peak / (1024 * 1024)).toFixed(1)} MiB/s`}>
      {samples.map((sample, index) => (
        <div key={index} className="min-w-0 flex-1 rounded-sm bg-[var(--success)] opacity-80" style={{ height: `${Math.max(3, Math.round((sample.Bytes / peak) * 100))}%` }} />
      ))}
    </div>
  );
}

/** The lane-allocation graph (the live worker-lane count over the last minute — the auto governor's ramp and shrink, or the pinned line). */
function LanesSparkline({ samples }: { samples: RateSample[] }) {
  // The empty window (fewer than two samples).
  if (samples.length < 2) {
    return <div className="h-8 rounded border border-dashed" aria-hidden />;
  }
  // The scale (the tallest allocation owns the full height; at least 4 so a pinned-2 line still shows shape).
  const peak = Math.max(4, ...samples.map((sample) => sample.Lanes));
  return (
    <div className="flex h-8 items-end gap-px rounded border bg-[var(--surface-hover)] p-px" role="img" aria-label={`The worker-lane allocation over the last ${samples.length} seconds — peak ${peak} lanes`} title={`The live worker-lane allocation, one bar per second · peak ${peak}`}>
      {samples.map((sample, index) => (
        <div key={index} className="min-w-0 flex-1 rounded-sm bg-[var(--primary)] opacity-60" style={{ height: `${Math.max(6, Math.round((sample.Lanes / peak) * 100))}%` }} />
      ))}
    </div>
  );
}

/** The GPU-dispatch graph (the accelerator's served jobs per second over the last minute — the engagement window in amber, one bar per second; a flat window on a CPU-only scan is an honest idle, not a broken chart). */
function GpuSparkline({ samples }: { samples: RateSample[] }) {
  // The empty window (fewer than two samples).
  if (samples.length < 2) {
    return <div className="h-8 rounded border border-dashed" aria-hidden />;
  }
  // The scale (the tallest GPU sample owns the full height).
  const peak = Math.max(1, ...samples.map((sample) => sample.Gpu));
  return (
    <div className="flex h-8 items-end gap-px rounded border bg-[var(--surface-hover)] p-px" role="img" aria-label={`The GPU dispatch rate over the last ${samples.length} seconds — peak ${peak.toLocaleString()} jobs per second`} title={`The GPU lane's served jobs, one bar per second · peak ${peak.toLocaleString()}`}>
      {samples.map((sample, index) => (
        <div key={index} className="min-w-0 flex-1 rounded-sm bg-[var(--warning)] opacity-80" style={{ height: `${Math.max(3, Math.round((sample.Gpu / peak) * 100))}%` }} />
      ))}
    </div>
  );
}

/** The cache-served graph (the digest-memo hits per second over the last minute — the reuse rate in the success color, one bar per second; a warm re-scan shows a plateau here while the read-rate chart stays flat). */
function MemoSparkline({ samples }: { samples: RateSample[] }) {
  // The empty window (fewer than two samples).
  if (samples.length < 2) {
    return <div className="h-8 rounded border border-dashed" aria-hidden />;
  }
  // The scale (the tallest memo sample owns the full height).
  const peak = Math.max(1, ...samples.map((sample) => sample.Memo));
  return (
    <div className="flex h-8 items-end gap-px rounded border bg-[var(--surface-hover)] p-px" role="img" aria-label={`The cache-served rate over the last ${samples.length} seconds — peak ${peak.toLocaleString()} digests per second`} title={`The digest-memo hits served, one bar per second · peak ${peak.toLocaleString()}`}>
      {samples.map((sample, index) => (
        <div key={index} className="min-w-0 flex-1 rounded-sm bg-[var(--success)] opacity-60" style={{ height: `${Math.max(3, Math.round((sample.Memo / peak) * 100))}%` }} />
      ))}
    </div>
  );
}

/** The workspace surface (progress + guidance), shown in the center column. */
export function ScanSurface() {
    // The state + actions.
    const ide = useIde();
    // The scanning flag.
    const scanning = IsScanning(ide.scan);
    // The live clock (a 1s tick while scanning — the elapsed, the stage elapsed and both ETA readouts re-render from it, keeping the render path pure).
    const [now, setNow] = React.useState(() => 0);
    React.useEffect(() => {
      if (!scanning) {
        return undefined;
      }
      setNow(Date.now());
      const tick = window.setInterval(() => setNow(Date.now()), 1000);
      return () => window.clearInterval(tick);
    }, [scanning]);
    // The live-statistics store subscription (unconditional — the hook order is fixed; the idle branch simply does not read the values).
    const liveStats = useLiveScanStats();
    // The drag-active highlight state.
    const [dropActive, setDropActive] = React.useState(false);
    // The statistics visibility preferences (persisted; the lazy read is client-side only — the boot skeleton covers the server render).
    const [stats, setStats] = React.useState<ScanStatsVisibility>(() => DefaultScanStatsVisibility());
    React.useEffect(() => {
      setStats(LoadScanStatsVisibility());
    }, []);
    // The per-second throughput sampler (component-local — it rides the 1s `now` tick that already re-renders this card, so the sparkline costs no extra store writes): each second while a scan runs, the ACTIVE stage's done-delta, the BytesHashed delta, the GPU-jobs delta and the memo-hits delta land in a rolling 60-sample window (per-second deltas — the honest rate, never an elapsed average that a stage transition would smear).
    const [rateHistory, setRateHistory] = React.useState<RateSample[]>([]);
    const previousDoneRef = React.useRef(0);
    const previousBytesRef = React.useRef(0);
    const previousGpuRef = React.useRef(0);
    const previousMemoRef = React.useRef(0);
    React.useEffect(() => {
      if (!scanning) {
        setRateHistory([]);
        previousDoneRef.current = 0;
        previousBytesRef.current = 0;
        previousGpuRef.current = 0;
        previousMemoRef.current = 0;
        return;
      }
      if (now === 0) {
        return;
      }
      // The active stage's done figure (the fast tier reads as its own step inside the quick phase).
      const phase = ide.scan.Phase;
      const activeDone = phase === "verify" ? liveStats.VerifyDone : phase === "full" ? liveStats.FullDone : phase === "quick" ? (liveStats.FastTotal > 0 ? liveStats.FastDone : liveStats.QuickDone) : phase === "enumerate" ? liveStats.FilesSeen : 0;
      const previousDone = previousDoneRef.current;
      previousDoneRef.current = activeDone;
      const previousBytes = previousBytesRef.current;
      previousBytesRef.current = liveStats.BytesHashed;
      const previousGpu = previousGpuRef.current;
      previousGpuRef.current = liveStats.GpuJobsServed;
      const previousMemo = previousMemoRef.current;
      previousMemoRef.current = liveStats.MemoHits;
      // The PAUSE FREEZE: a paused scan hashes nothing, so the per-second deltas are all zero — appending them anyway made every graph slide sideways on flat bars while the scan stood still (the "graphs are still moving while paused" report). The window FREEZES instead (the last real second stays at the right edge), while the reference counters above keep refreshing so the RESUME cannot spike one giant bar across the pause.
      if (liveStats.Paused) {
        return;
      }
      setRateHistory((prev) => [...prev.slice(-59), { Items: Math.max(0, activeDone - previousDone), Bytes: Math.max(0, liveStats.BytesHashed - previousBytes), Lanes: liveStats.LiveLanes, Gpu: Math.max(0, liveStats.GpuJobsServed - previousGpu), Memo: Math.max(0, liveStats.MemoHits - previousMemo) }]);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the sampler reads the live store's snapshot per 1s tick; a paused tick only refreshes the references.
    }, [now, scanning]);
    // NOTE: the document-title + taskbar progress mirror lives in ScanProgressMirror (an always-mounted shell component) — this surface USED to own it, so the tab jump to Results at completion unmounted the writer and the taskbar button stayed lodged at the last stage ratio (the 80%-stuck report).
    // The visibility patcher (one write per toggle — the chip stays the source of truth).
    const patchStats = (patch: Partial<ScanStatsVisibility>) => {
      setStats((prev) => {
        const next = { ...prev, ...patch };
        SaveScanStatsVisibility(next);
        return next;
      });
    };
    // The idle guidance state.
    if (!scanning && !ide.progress) {
      return (
        <div className="flex h-full items-center justify-center p-6" data-tutorial="scan-surface" onDragOver={(event) => { if (!event.dataTransfer.types.includes("Files")) { return; } event.preventDefault(); event.dataTransfer.dropEffect = "copy"; setDropActive(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) { setDropActive(false); } }} onDrop={(event) => { setDropActive(false); if (!event.dataTransfer.types.includes("Files")) { return; } void GrantDrop(ide, event); }}>
          <div className={`w-full max-w-xl rounded ${dropActive ? "border-2 border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_6%,transparent)]" : ""}`}>
            <h2 className="text-base font-semibold">{ide.roots.length === 0 ? "Grant a folder to start" : "Ready to scan"}</h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--text-muted)]">
              {ide.roots.length === 0 ? "Add a root in the Sources sidebar (the + Add button). DupeXam walks the granted folder, hashes every candidate, and lists the duplicate groups here." : `${ide.roots.length} root${ide.roots.length === 1 ? "" : "s"} granted: ${ide.roots.map((root) => root.Name).join(", ")}. Press Scan (or Ctrl+Enter) — results land in the Results tab when the pipeline finishes.`}
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-muted)]">Every criterion's help card and the Help menu's test-corpus rehearsal cover the safe-first paths.</p>
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="rounded border bg-[var(--surface)] p-3">
                <div className="text-xs font-semibold">1 · Enumerate</div>
                <div className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">Walk the granted tree; apply size, extension, exclude and hidden filters.</div>
              </div>
              <div className="rounded border bg-[var(--surface)] p-3">
                <div className="text-xs font-semibold">2 · Hash</div>
                <div className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">Size-salted quick checksums under {FindHashAlgo(ide.settings.performance.quickHashAlgo)?.Label ?? "SHA-256"}, then the confirming full SHA-256 on collisions, in worker lanes.</div>
              </div>
              <div className="rounded border bg-[var(--surface)] p-3">
                <div className="text-xs font-semibold">3 · Act</div>
                <div className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">Pick a strategy, review keepers, then move, trash, or delete with a recovery manifest.</div>
              </div>
            </div>
            {/* The web-build desktop recommendation (absent inside the Electron shell — the bridge probe suppresses it). */}
            <DesktopRecommendation />
          </div>
        </div>
 );
    }
    // The live pipeline measurements: the HOT counters (files seen, stage done/total pairs, the byte figures, the lane count) come from the EXTERNAL store — this card re-renders on every tick while the rest of the IDE stands still. The paused flag rides the context (it changes on click, not on tick).
    const live = liveStats;
    const scan = { ...ide.scan, FilesSeen: live.FilesSeen, FilesFiltered: live.FilesFiltered, BytesSeen: live.BytesSeen, Rate: live.Rate, QuickDone: live.QuickDone, QuickTotal: live.QuickTotal, FastDone: live.FastDone, FastTotal: live.FastTotal, FullDone: live.FullDone, FullTotal: live.FullTotal, VerifyDone: live.VerifyDone, VerifyTotal: live.VerifyTotal, BytesHashed: live.BytesHashed, Candidates: live.Candidates, PreMatches: live.PreMatches, GroupsFound: live.GroupsFound, DuplicateFiles: live.DuplicateFiles, WastedLive: live.WastedLive, CacheHits: live.CacheHits, CacheFiles: live.CacheFiles, CacheBytes: live.CacheBytes, StartedAt: live.StartedAt, StageStartedAt: live.StageStartedAt };
    const elapsedMs = scan.StartedAt > 0 && now > 0 ? now - scan.StartedAt : 0;
    const stageElapsedMs = scan.StageStartedAt > 0 && now > 0 ? now - scan.StageStartedAt : 0;
    const totalEtaMs = live.ProgressRatio > 0.05 && elapsedMs > 0 ? ((1 - live.ProgressRatio) / Math.max(0.0001, live.ProgressRatio)) * elapsedMs : null;
    // The stage list is FILTERED (verify and similar render only when their criteria armed them), so the active index must be measured against the SAME filtered list — the old code indexed the unfiltered SCAN_STAGE_IDS while mapping the filtered list, so with either stage unarmed the active chip lit the WRONG slot and the last stage never completed while it ran.
    const stageList = SCAN_STAGE_IDS.filter((id) => (id === "verify" ? ide.criteria.VerifyBytes : id === "similar" ? ide.criteria.Similar : true));
    const mappedPhase = scan.Phase === "done" ? "similar" : scan.Phase === "quick" || scan.Phase === "full" ? scan.Phase : (scan.Phase as (typeof SCAN_STAGE_IDS)[number]);
    const activeStageIndex = stageList.indexOf(mappedPhase);
    const stageStates = stageList.map((id, idx) => ({ Id: id, Label: id === "quick" ? `Quick hash (${FindHashAlgo(ide.settings.performance.quickHashAlgo)?.Label ?? "SHA-256"})` : SCAN_STAGE_LABELS[id], Done: idx < activeStageIndex || scan.Phase === "done", Active: idx === activeStageIndex && scan.Phase !== "done" }));
    return (
      <div className="dupexam-scroll h-full overflow-y-auto" data-tutorial="scan-surface">
        <div className="mx-auto w-full max-w-[110rem] p-6">
          {/* The live progress card. */}
          <div className="rounded border bg-[var(--surface)] p-4">
            {/* The header row: the animated scan glyph, the stage label, the running clock (the detail moved onto its own wrapping lines below — a long "N / N · N candidates · N pre-matches" line used to truncate behind an ellipsis; every fact now shows in full). */}
            <div className="flex flex-wrap items-center gap-2">
              <Loader2 className={`size-4 shrink-0 text-[var(--primary)] ${scan.Paused ? "" : "animate-spin"}`} aria-hidden="true" />
              <span className="text-sm font-medium">{scan.Paused ? `${live.ProgressLabel || "Scanning"} — paused` : live.ProgressLabel || "Scanning"}</span>
              <span className="ml-auto tabular text-[11px] text-[var(--text-muted)]" title="The time since this scan started">{elapsedMs > 0 ? `running for ${FormatDurationMs(elapsedMs)}` : "starting…"}</span>
            </div>
            {/* The live detail lines: one fact per line (newline-separated by the scan runner), each wrapping to the card's full width — nothing is cut off behind an ellipsis at any viewport width. */}
            {live.ProgressDetail && (
              <p className="mt-1 min-w-0 whitespace-pre-line break-words text-xs leading-relaxed text-[var(--text-muted)]">{live.ProgressDetail}</p>
            )}
            {/* The progress bar with the live shimmer (the moving highlight reads as files flowing through the pipeline). */}
            <div className="mt-3 h-1.5 overflow-hidden rounded bg-[var(--surface-hover)]" role="progressbar" aria-valuenow={Math.round(live.ProgressRatio * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Scan progress">
              <div className={`relative h-full bg-[var(--primary)] transition-[width] duration-200 ${live.ProgressRatio > 0 && live.ProgressRatio < 1 ? "dupexam-scan-shimmer" : ""}`} style={{ width: `${Math.round(live.ProgressRatio * 100)}%` }} />
            </div>
            {/* The pipeline stage tracker (each chip settles as its stage completes; the active chip pulses). */}
            {stats.Stages && (
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5" role="list" aria-label="Pipeline stages">
                {stageStates.map((stage) => (
                  <span key={stage.Id} role="listitem" className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${stage.Active ? "dupexam-scan-pulse border-[var(--primary)] text-[var(--primary)]" : stage.Done ? "border-[var(--success)]/50 text-[var(--success)]" : "text-[var(--text-muted)]"}`}>
                    {stage.Done ? "✓" : stage.Active ? "▶" : "·"} {stage.Label}
                  </span>
                ))}
              </div>
            )}
            {/* The statistics grid header: the master toggle + the per-section chips (a hidden card is one click away). */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Statistics</span>
              <Switch checked={stats.Master} onCheckedChange={(checked) => patchStats({ Master: checked })} aria-label="Show or hide the scan statistics" title="The whole statistics grid (the stage chips above have their own toggle)" />
              {stats.Master && (
                <>
                  <StatChip label="Stages" on={stats.Stages} onToggle={(next) => patchStats({ Stages: next })} />
                  <StatChip label="Files" on={stats.Enumeration} onToggle={(next) => patchStats({ Enumeration: next })} />
                  <StatChip label="Hashes" on={stats.Hashing} onToggle={(next) => patchStats({ Hashing: next })} />
                  <StatChip label="Duplicates" on={stats.Duplicates} onToggle={(next) => patchStats({ Duplicates: next })} />
                  <StatChip label="CPU" on={stats.HardwareCpu} onToggle={(next) => patchStats({ HardwareCpu: next })} />
                  <StatChip label="GPU" on={stats.HardwareGpu} onToggle={(next) => patchStats({ HardwareGpu: next })} />
                  <StatChip label="Time" on={stats.Time} onToggle={(next) => patchStats({ Time: next })} />
                  <StatChip label="Cache" on={stats.Cache} onToggle={(next) => patchStats({ Cache: next })} />
                  <StatChip label="Graphs" on={stats.Graphs} onToggle={(next) => patchStats({ Graphs: next })} />
                </>
              )}
            </div>
            {/* The statistics cards — four columns at wide widths (eight panels: the hardware split into a CPU card and a GPU accelerator card), two on tablets, one on phones. */}
            {stats.Master && (
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-4">
                {stats.Enumeration && (
                  <StatCard title="Enumerated files" icon={<Files className="size-3" aria-hidden="true" />}>
                    <StatRow label="Files seen" value={scan.FilesSeen.toLocaleString()} title="The files the walker accepted so far (after the size, extension, exclude and hidden filters)" />
                    <StatRow label="Filtered by criteria" value={scan.FilesFiltered > 0 ? scan.FilesFiltered.toLocaleString() : "—"} title="The files the walker SAW but the criteria rejected — hidden dot-files and folders, zero-byte files, size bounds, the extension allow-list and the exclude patterns. Root chips and drop toasts stage the RAW count, so this row explains the difference (a tree staging 69,828 files with 69,500 kept is 328 filtered here, not 328 lost)." />
                    <StatRow label="Bytes seen" value={FormatBytes(scan.BytesSeen)} title="The summed size of the enumerated files" />
                    <StatRow label="Walk rate" value={`${Math.round(scan.Rate).toLocaleString()} files/s`} title="The enumeration rate (files per second since the scan started)" />
                    <StatRow label="Pre-hashed in walk" value={live.StreamedQuick > 0 ? `${live.StreamedQuick.toLocaleString()} checksums` : "—"} title="The quick checksums the enumeration OVERLAP hashed while the walk still ran (Settings ▸ Performance ▸ Overlap hashing) — the quick stage starts near-finished when the walk ends" />
                    <StatRow label="Roots" value={`${ide.roots.length}`} title="The granted roots this scan reads" />
                  </StatCard>
                )}
                {stats.Hashing && (
                  <StatCard title="Hash pipeline" icon={<HardDrive className="size-3" aria-hidden="true" />}>
                    <div className="space-y-1.5">
                      <div>
                        <div className="flex items-baseline justify-between gap-2"><span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]" title="The PREFILTER digest — Settings ▸ Performance ▸ Quick-hash algorithm owns the choice. The row names the algorithm this scan actually dispatched (MD5 here means MD5 ran; the picker IS applied)">Quick checksums ({FindHashAlgo(ide.settings.performance.quickHashAlgo)?.Label ?? "SHA-256"})</span><span className="tabular text-xs font-medium">{scan.QuickDone.toLocaleString()} / {scan.QuickTotal.toLocaleString()}</span></div>
                        <MiniBar done={scan.QuickDone} total={scan.QuickTotal} />
                      </div>
                      {scan.FastTotal > 0 && (
                        <div>
                          <div className="flex items-baseline justify-between gap-2"><span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Fast digests</span><span className="tabular text-xs font-medium">{scan.FastDone.toLocaleString()} / {scan.FastTotal.toLocaleString()}</span></div>
                          <MiniBar done={scan.FastDone} total={scan.FastTotal} />
                        </div>
                      )}
                      <div>
                        <div className="flex items-baseline justify-between gap-2"><span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]" title="The CONFIRMING digest — always SHA-256 no matter which quick algorithm the picker holds (the recovery-manifest integrity contract never changes). Seeing this row is not the quick setting being ignored: it is the second, independent tier">Full digests (SHA-256 confirm)</span><span className="tabular text-xs font-medium">{scan.FullDone.toLocaleString()} / {scan.FullTotal.toLocaleString()}</span></div>
                        <MiniBar done={scan.FullDone} total={scan.FullTotal} />
                      </div>
                      {scan.VerifyTotal > 0 && (
                        <div>
                          <div className="flex items-baseline justify-between gap-2"><span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Verified pairs</span><span className="tabular text-xs font-medium">{scan.VerifyDone.toLocaleString()} / {scan.VerifyTotal.toLocaleString()}</span></div>
                          <MiniBar done={scan.VerifyDone} total={scan.VerifyTotal} />
                        </div>
                      )}
                    </div>
                    <StatRow label="Bytes read" value={FormatBytes(scan.BytesHashed)} title="The bytes the hash and verify stages READ from disk (quick samples + fast + full + verify pairs, and the streamed pre-hashes the enumeration overlap dispatched; memo hits read nothing)" />
                    <StatRow label="Read rate" value={rateHistory.length > 0 ? `${FormatBytes(rateHistory[rateHistory.length - 1].Bytes)}/s` : "—"} title="The bytes the hash and verify stages read in the LAST second (the graphs row's byte twin — quick samples, fast and full reads, and verify pairs)" />
                    <StatRow label="Stage rate" value={stageElapsedMs > 1200 && (scan.QuickTotal > 0 || scan.FullTotal > 0 || scan.VerifyTotal > 0) ? `${(Math.round((scan.Phase === "full" ? scan.FullDone : scan.Phase === "verify" ? scan.VerifyDone : scan.QuickDone) / Math.max(0.001, stageElapsedMs / 1000) * 10) / 10).toLocaleString()} items/s` : "—"} title="The active stage's throughput (items per second since its first tick)" />
                  </StatCard>
                )}
                {stats.Duplicates && (
                  <StatCard title="Duplicates found" icon={<ClipboardCopy className="size-3" aria-hidden="true" />}>
                    <StatRow label="Size candidates" value={scan.Candidates.toLocaleString()} title="The files sharing a size with at least one other file (the set the hash stages work over)" />
                    <StatRow label="Pre-matches" value={scan.PreMatches.toLocaleString()} title="Same folder + same name + same size groups the prefilter surfaced before any byte was hashed" />
                    <StatRow label="Groups found" value={scan.GroupsFound.toLocaleString()} title="The duplicate groups the pipeline confirmed so far (exact groups; the similar pass appends its own when armed)" />
                    <StatRow label="Duplicate files" value={scan.DuplicateFiles.toLocaleString()} title="The members inside the live groups" />
                    <StatRow label="Wasted bytes" value={FormatBytes(scan.WastedLive)} title="The reclaimable bytes inside the live EXACT groups (the similar groups' estimates stay marked with ~ in the results)" />
                  </StatCard>
                )}
                {stats.HardwareCpu && (
                  <StatCard title="CPU &amp; lanes" icon={<Cpu className="size-3" aria-hidden="true" />}>
                    <StatRow label="CPU cores" value={live.CpuCores > 0 ? `${live.CpuCores.toLocaleString()} logical` : "—"} title="The machine's logical processor count (navigator.hardwareConcurrency — the auto governor's ceiling reads min(32, 2 × cores))" />
                    <StatRow label="Device memory" value={live.DeviceMemoryGb > 0 ? `~${live.DeviceMemoryGb.toLocaleString()} GB` : "—"} title="The machine's approximate RAM (navigator.deviceMemory — a Chromium hint rounded to a power of two; the dash names browsers that do not expose the figure rather than guessing)" />
                    <StatRow label="Worker lanes" value={live.Governor ? `${live.LiveLanes.toLocaleString()} live (auto, up to ${Math.max(live.PinnedLanes, live.LiveLanes).toLocaleString()})` : `${live.PinnedLanes.toLocaleString()} (pinned)`} title={live.Governor ? "The auto governor's live lane allocation — it ramps between 1 and 32 while the scan works, following the stage's throughput" : "The pinned worker-lane count (Settings → Performance → Hash workers)"} />
                    <StatRow label="Peak lanes" value={live.PeakLanes > 0 ? `${live.PeakLanes.toLocaleString()} this scan` : "—"} title="The high-water lane allocation this scan reached — a governor ramp that already shrank back stays visible here instead of rewriting history" />
                    <StatRow label="Lane mode" value={live.Governor ? "Auto governor (1.5 s samples)" : "Pinned"} title={live.Governor ? "The governor samples the stage throughput every 1.5 seconds — rising throughput grows the pool, two regressing windows shrink it; only idle lanes are ever reclaimed" : "Settings → Performance → Hash workers pins the count for the whole scan"} />
                    <StatRow label="Items in flight" value={live.LiveLanes > 0 ? `${live.LiveLanes.toLocaleString()} concurrent digests` : "—"} title="The digest jobs the CPU worker lanes can carry at once right now — the pool's live dispatch width" />
                  </StatCard>
                )}
                {stats.HardwareGpu && (
                  <StatCard title="GPU accelerator" icon={<Monitor className="size-3" aria-hidden="true" />}>
                    <StatRow label={live.GpuActive ? "GPU accelerator" : live.GpuProbe ? "GPU probe" : "GPU"} value={live.GpuProbe ? (live.GpuProbeStartedAt > 0 && now > 0 ? (() => { const elapsed = Math.max(0, Math.round((now - live.GpuProbeStartedAt) / 1000)); return elapsed <= 12 ? `probing… ${elapsed}s of 12s` : `probing… ${elapsed}s — retiring the lane`; })() : "probing…") : live.GpuActive ? live.GpuLabel : live.GpuLabel ? `${live.GpuLabel} — CPU lanes` : "off / unavailable"} title={live.GpuProbe ? "The GPU worker is probing the machine's WebGPU adapter (requestAdapter + requestDevice + the compute-pipeline compile) against ONE overall 12-second budget — the row names the adapter the moment the handshake lands, the refusal reason when it does not, and never probes past the budget (a slow driver can never stack two 12-second waits the way the old per-step races did). A crashed lane respawns and re-probes with its OWN fresh budget — the counter re-bases, so 'Ns of 12s' always measures the current boot — and a pool-side watchdog retires a silent wedge at 15 seconds. A warm session replays its cached handshake instantly: the probe runs once per session, not once per scan" : live.GpuActive ? "The WebGPU adapter serving the SHA-256 quick checksums in batched GPU dispatches — the fast, full and verify stages always run on the CPU lanes; an 'idle' note names why no job reached the GPU this scan (the digest cache served everything, or the quick algorithm is not SHA-256)" : "The reason the WebGPU lane refused — the CPU worker lanes carry the whole scan at full speed; a desktop shell booted with GPU acceleration disabled names that here"} />
                    <StatRow label="GPU jobs served" value={live.GpuJobsServed > 0 ? live.GpuJobsServed.toLocaleString() : "0"} title="The quick-checksum jobs the GPU lane has actually served this scan — an engaged adapter that served zero names why it stayed idle (the digest cache answered everything, or the quick algorithm is not SHA-256)" />
                    <StatRow label="GPU share of quick" value={live.GpuActive && live.GpuJobsServed > 0 ? `${Math.round((live.GpuJobsServed / Math.max(1, live.QuickDone + live.StreamedQuick)) * 100)}%` : "—"} title="The accelerator's share of the quick checksums completed so far (the streamed pre-hashes included); the rest rode the CPU worker lanes" />
                    <StatRow label="Batching" value={live.GpuActive ? "up to 256 files / 16 MiB per dispatch" : "—"} title="The GPU lane's dispatch batching — one workgroup per file, capped at 256 staged files or 16 MiB per dispatch with a 12 ms flush hold" />
                    <StatRow label="Stages served" value={live.GpuActive ? "Quick checksums only" : "—"} title="The fast, full and verify stages always run on the CPU worker lanes — the GPU batch implements the SHA-256 quick checksum only" />
                  </StatCard>
                )}
                {stats.Time && (
                  <StatCard title="Time" icon={<Timer className="size-3" aria-hidden="true" />}>
                    <StatRow label="Elapsed" value={elapsedMs > 0 ? FormatDurationMs(elapsedMs) : "—"} title="The time since this scan started" />
                    <StatRow label="Stage elapsed" value={stageElapsedMs > 0 ? FormatDurationMs(stageElapsedMs) : "—"} title="The time the CURRENT pipeline stage has been running" />
                    <StatRow label="Estimated left" value={totalEtaMs !== null ? `~${FormatDurationMs(totalEtaMs)}` : "measuring…"} title="The whole-scan estimate from the overall progress ratio (settles once the scan passes its first measurable stage)" />
                    <StatRow label="Stage left" value={scan.Phase === "full" ? StageEtaLabel(scan.FullDone, scan.FullTotal, stageElapsedMs) : scan.Phase === "verify" ? StageEtaLabel(scan.VerifyDone, scan.VerifyTotal, stageElapsedMs) : scan.Phase === "quick" ? StageEtaLabel(scan.QuickDone, scan.QuickTotal, stageElapsedMs) : "—"} title="The CURRENT stage's own estimate from its done/total counters" />
                    <StatRow label="Estimated total" value={totalEtaMs !== null ? FormatDurationMs(elapsedMs + totalEtaMs) : "—"} title="The estimated whole-scan duration (elapsed + the remaining estimate)" />
                  </StatCard>
                )}
                {stats.Cache && (
                  <StatCard title="Digest cache" icon={<Database className="size-3" aria-hidden="true" />}>
                    <StatRow label="Served digests" value={scan.CacheHits > 0 ? scan.CacheHits.toLocaleString() : "—"} title="The digests the persistent digest cache served over unchanged files — Settings ▸ Performance ▸ Persistent digest cache owns the switch" />
                    <StatRow label="Served files" value={scan.CacheFiles > 0 ? scan.CacheFiles.toLocaleString() : "—"} title="The unchanged files whose cached digests the scan reused (path + size + mtime validated — a changed file re-hashes as if never cached)" />
                    <StatRow label="Bytes not read" value={scan.CacheBytes > 0 ? FormatBytes(scan.CacheBytes) : "—"} title="The estimated bytes never read from disk because the digest cache served them (quick hits save the sampled windows; fast and full hits save the whole file)" />
                    <StatRow label="Streamed pre-hits" value={live.StreamedQuick > 0 ? `${live.StreamedQuick.toLocaleString()} during the walk` : "—"} title="The quick checksums the enumeration overlap hashed while the walk still ran — the overlap's own memo hits never dispatch a job at all" />
                  </StatCard>
                )}
              </div>
            )}
            {/* The performance graphs row — the last minute of the scan as three charts (items per second, bytes per second, the lane allocation). A PAUSED scan FREEZES the window (no zero bars slide in) and the header names the pause so the still chart reads as intentional, not stuck. */}
            {stats.Master && stats.Graphs && (
              <div className="mt-2 rounded border bg-[var(--surface)] p-2.5">
                <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  <Gauge className="size-3" aria-hidden="true" />
                  Performance graphs
                  <span className="font-normal normal-case">· the last {Math.max(2, rateHistory.length)} seconds</span>
                  {live.Paused && <span className="rounded border border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_12%,transparent)] px-1.5 py-0.5 text-[9px] font-medium normal-case text-[var(--warning)]" title="The scan is paused — the graphs hold their last real second instead of sliding flat zero bars; resume restarts the sampling without a spike">paused — frozen window</span>}
                </div>
                {/* The five-chart row: four on a laptop, five on a wide desktop — every chart carries its own average so the row reads without cross-referencing. */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-5">
                  <div>
                    <div className="flex items-baseline justify-between gap-2"><span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Item rate</span><span className="tabular text-xs font-medium">{rateHistory.length > 0 ? `${Math.round(rateHistory.reduce((acc, sample) => acc + sample.Items, 0) / rateHistory.length).toLocaleString()} items/s avg` : "—"}</span></div>
                    <div className="mt-1"><RateSparkline samples={rateHistory} /></div>
                  </div>
                  <div>
                    <div className="flex items-baseline justify-between gap-2"><span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Read rate</span><span className="tabular text-xs font-medium">{rateHistory.length > 0 ? `${FormatBytes(rateHistory.reduce((acc, sample) => acc + sample.Bytes, 0) / rateHistory.length)}/s avg` : "—"}</span></div>
                    <div className="mt-1"><BytesSparkline samples={rateHistory} /></div>
                  </div>
                  <div>
                    <div className="flex items-baseline justify-between gap-2"><span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Lane allocation</span><span className="tabular text-xs font-medium">{rateHistory.length > 0 ? `${live.LiveLanes.toLocaleString()} live now` : "—"}</span></div>
                    <div className="mt-1"><LanesSparkline samples={rateHistory} /></div>
                  </div>
                  <div>
                    <div className="flex items-baseline justify-between gap-2"><span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">GPU dispatches</span><span className="tabular text-xs font-medium">{rateHistory.length > 0 ? `${Math.round(rateHistory.reduce((acc, sample) => acc + sample.Gpu, 0) / rateHistory.length).toLocaleString()}/s avg` : "—"}</span></div>
                    <div className="mt-1"><GpuSparkline samples={rateHistory} /></div>
                  </div>
                  <div>
                    <div className="flex items-baseline justify-between gap-2"><span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Cache served</span><span className="tabular text-xs font-medium">{rateHistory.length > 0 ? `${Math.round(rateHistory.reduce((acc, sample) => acc + sample.Memo, 0) / rateHistory.length).toLocaleString()}/s avg` : "—"}</span></div>
                    <div className="mt-1"><MemoSparkline samples={rateHistory} /></div>
                  </div>
                </div>
              </div>
            )}
            {/* The running-scan note (the locked operations the guard refuses — stated here so the warning never surprises). */}
            <p className="mt-3 rounded border border-dashed px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">While this scan runs, the strategy, selection, disposition, preset and checkpoint actions are locked — cancel or pause the scan first; a refused change names itself in a toast. The roots and criteria on the sidebar apply from the next scan.</p>
            {/* The controls row. */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {scan.Paused ? (
                <Button variant="outline" size="sm" onClick={() => ide.ResumeScan()}>
                  <Play className="size-3.5" /> Resume
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={() => ide.PauseScan()}>
                  <Pause className="size-3.5" /> Pause
                </Button>
              )}
              <Button variant="destructive" size="sm" onClick={() => RequestScanCancel(ide)} title="A confirmation opens first — the checkpoint keeps the walk">
                Cancel the scan
              </Button>
              {/* The run-summary copy (the report-ready line: files, bytes, groups, wasted, the GPU's share and the duration — one click to the clipboard). */}
              <Button variant="outline" size="sm" title="Copy the run summary — files, bytes, groups, reclaimable space, the accelerator's share and the running time — as one report-ready line" onClick={() => { const summary = `DupeXam scan — ${scan.FilesSeen.toLocaleString()} files (${FormatBytes(scan.BytesSeen)}) · ${live.GroupsFound.toLocaleString()} duplicate groups · ${live.DuplicateFiles.toLocaleString()} duplicate files · ${FormatBytes(live.WastedLive)} reclaimable${live.GpuJobsServed > 0 ? ` · GPU ${Math.round((live.GpuJobsServed / Math.max(1, live.QuickDone + live.StreamedQuick)) * 100)}% of quick checksums` : ""} · ${FormatDurationMs(elapsedMs)} elapsed${live.CacheHits > 0 ? ` · ${live.CacheHits.toLocaleString()} digests from the cache` : ""}`; void ide.CopyToClipboard(summary, "other").then((wrote) => { if (wrote) { ide.Toast("The run summary is on the clipboard.", "info", "Summary copied"); } }); }}>
                <ClipboardCopy className="size-3.5" aria-hidden="true" /> Copy summary
              </Button>
              <span className="ml-auto tabular text-[10px] text-[var(--text-muted)]" title={`${scan.FilesSeen.toLocaleString()} files · ${FormatBytes(scan.BytesSeen)} enumerated so far`}>{scan.FilesSeen.toLocaleString()} files · {FormatBytes(scan.BytesSeen)}</span>
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-[var(--text-muted)]">Reading real bytes from the granted roots. The pipeline resumes exactly where it stopped.</p>
          </div>
        </div>
      </div>
 );
  }

/** The always-mounted scan-progress mirror (E25/E26): the document title and the desktop shell's taskbar button carry the live stage + percent from ONE shell-level writer that never unmounts mid-run. This surface used to live inside ScanSurface — the completion tab jump to Results unmounted it, so the taskbar button stayed lodged at the last stage ratio forever (the 80%-stuck report) and the tab title never reset. Throttled to whole percents so the title setter and the IPC never ride the 8-10 Hz store ticks. */
export function ScanProgressMirror() {
  // The state + actions.
  const ide = useIde();
  // The live statistics store subscription (the mirror reads the hot figures without re-rendering anything else).
  const liveStats = useLiveScanStats();
  // The scanning flag (the IDE context's phase — the terminal phases are done, cancelled, error and idle).
  const scanning = IsScanning(ide.scan);
  // The live values through a ref (the terminal effect reads the LATEST figures on its flip without re-running per tick).
  const liveRef = React.useRef(liveStats);
  liveRef.current = liveStats;
  // The last title written (the whole-percent change gate).
  const writtenRef = React.useRef("");
  // The completion-flash timer (a finished scan shows the full bar for a moment before the clear — the taskbar reads "finished", not "stuck").
  const flashRef = React.useRef<number | null>(null);
  // The terminal-path clear: fires the moment scanning flips false from ANY surface — completion, cancel, error or reset — and always restores the title and the taskbar button, never lodging at the last stage ratio.
  React.useEffect(() => {
    if (scanning) {
      return undefined;
    }
    // The desktop bridge (absent in the plain browser — the title half still applies).
    const bridge = GetDesktopBridge();
    if (writtenRef.current) {
      document.title = "DupeXam";
      writtenRef.current = "";
    }
    if (ide.scan.Phase === "done" && bridge?.setProgress) {
      // The completion flash: the full bar for 1.5 s, then the clear.
      void bridge.setProgress(1);
      flashRef.current = window.setTimeout(() => {
        flashRef.current = null;
        if (bridge.setProgress) {
          void bridge.setProgress(-1);
        }
      }, 1500);
      return () => {
        // The flip-away cleanup cancels a pending flash AND clears the bar (idempotent — a later scan re-arms its own bar).
        if (flashRef.current !== null) {
          window.clearTimeout(flashRef.current);
          flashRef.current = null;
        }
        if (bridge.setProgress) {
          void bridge.setProgress(-1);
        }
      };
    }
    if (bridge?.setProgress) {
      void bridge.setProgress(-1);
    }
    return undefined;
  }, [scanning, ide.scan.Phase]);
  // The live half: while a scan runs, write the title + the taskbar ratio on whole-percent changes (the store ticks 8-10 Hz; the setters only ride the changes).
  React.useEffect(() => {
    if (!scanning) {
      return;
    }
    const live = liveRef.current;
    const pct = Math.round(live.ProgressRatio * 100);
    const nextTitle = `${live.ProgressLabel || "Scanning"} — ${pct}% · DupeXam`;
    if (nextTitle !== writtenRef.current) {
      writtenRef.current = nextTitle;
      document.title = nextTitle;
      const bridge = GetDesktopBridge();
      if (bridge?.setProgress) {
        void bridge.setProgress(pct / 100);
      }
    }
  });
  // The mirror renders nothing — it only owns the two out-of-tree reflections.
  return null;
}
