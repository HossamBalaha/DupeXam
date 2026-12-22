"use client";

/** The settings dialog: a fixed-height vertical-rail modal whose content pushes to the top (the height never jumps between tabs), a flat search across ALL tabs (the flat-search contract: a scope checkbox, a live match count, a results list carrying the current value + the tab badge, and a jump that highlights the target row), a first-open skeleton, and a footer carrying Export / Import / Reset on the LEFT and the Save (apply & close) button on the RIGHT. Every change applies instantly and is stored locally; the "Stored locally" note lives as the header badge. */
import * as React from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useIde, useModals } from "@/components/dupexam/ide-state";
import { THEMES, AllThemes, FindTheme, LoadCustomTheme, SaveCustomTheme, ClearCustomTheme, type ThemeDef } from "@/lib/dupexam/themes";
import { STRATEGIES, STRATEGY_CATEGORIES } from "@/lib/dupexam/selector";
import { DownloadText } from "@/lib/dupexam/utils";
import { HASH_ALGORITHMS, FindHashAlgo, HashAlgoHint, HashAlgoChips } from "@/lib/dupexam/hash-algos";

/** The row-label context — every Switch inside a Row announces the row's own name to screen readers (the audit C-3 fix: the switch control itself carries the label, so a screen reader says "High contrast" instead of "toggle"). */
const RowLabelContext = React.createContext<string>("");

/** The row-aware Switch: reads the enclosing Row's label and carries it as the aria-label the control itself announces. */
function LabeledSwitch(props: React.ComponentProps<typeof Switch>) {
  const label = React.useContext(RowLabelContext);
  return <Switch aria-label={label || undefined} {...props} />;
}
import { MultiPickField, EXCLUDE_ITEMS } from "@/components/dupexam/scan-view";
import { LOCALE_PACKS } from "@/lib/dupexam/strings";
import type { Settings } from "@/lib/dupexam/settings";
import { WIZARD_DONE_KEY } from "@/lib/dupexam/config";
import { Download, RotateCcw, Search, Upload, Save, HardDriveDownload, Palette, Accessibility, SlidersHorizontal, Gauge, FolderSearch, Bell, Database, ListTree, Wand2, Trash2, CornerDownLeft, Monitor, Boxes } from "lucide-react";
import { GetDesktopBridge, type DesktopShellConfig } from "@/lib/dupexam/fs-compat";
import { DigestCacheEntryCount, ClearDigestCache } from "@/lib/dupexam/digest-cache";

/** One settings row (label + control + hint) — tagged with its search keywords and its search-index key. The wide variant stacks the control under the label (full-width grids like the theme picker). */
function Row({ label, hint, keywords, wide, id, children }: { label: string; hint?: string; keywords?: string; wide?: boolean; id?: string; children: React.ReactNode }) {
  // The row classes (the highlight ring rides the id element; the horizontal padding keeps the ring from ever touching the text).
  const shell = `border-b px-3 py-3 last:border-b-0 ${id ? "scroll-mt-2 rounded" : ""}`;
  // The row layout (data-row-label powers the legacy per-tab filter).
  if (wide) {
    return (
      <RowLabelContext.Provider value={label}>
      <div id={id} className={`flex flex-col gap-2 ${shell}`} data-settings-row data-row-label={`${label} ${hint ?? ""} ${keywords ?? ""}`}>
        <div className="min-w-0">
          <div className="text-sm font-medium">{label}</div>
          {hint && <div className="mt-0.5 text-xs text-[var(--text-muted)]">{hint}</div>}
        </div>
        <div className="w-full">{children}</div>
      </div>
      </RowLabelContext.Provider>
 );
  }
  return (
    <RowLabelContext.Provider value={label}>
    <div id={id} className={`flex items-center gap-3 ${shell}`} data-settings-row data-row-label={`${label} ${hint ?? ""} ${keywords ?? ""}`}>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-[var(--text-muted)]">{hint}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
    </RowLabelContext.Provider>
 );
}

/** One section block (a labeled group of rows feeding the jump bar). */
function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  // The section wrapper (the h3 feeds the jump bar).
  return (
    <section className="pb-2" data-settings-section>
      <h3 id={id} className="mb-1 scroll-mt-4 px-3 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{title}</h3>
      {children}
    </section>
 );
}

/** The select control wrapper (flat list, or a CATEGORIZED list when options carry a group — the header rows make a long registry like the 21 strategies scannable). */
function Pick<T extends string>({ value, options, onChange, ariaLabel }: { value: T; options: { value: string; label: string; group?: string }[]; onChange(value: T): void; ariaLabel?: string }) {
  // The category grouping (options without a group render flat first).
  const grouped = options.some((option) => option.group);
  // The select wiring.
  return (
    <Select value={value} onValueChange={(next) => onChange(next as T)}>
      <SelectTrigger className="h-8 w-52" aria-label={ariaLabel ?? "Select value"}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-80">
        {grouped ? (
          options.filter((option) => !option.group).map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))
        ) : null}
        {grouped ? [...new Set(options.map((option) => option.group).filter(Boolean))].map((group) => (
          <SelectGroup key={group as string}>
            <SelectLabel className="text-[10px] font-semibold uppercase tracking-wider">{group as string}</SelectLabel>
            {options.filter((option) => option.group === group).map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectGroup>
        )) : options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
 );
}

/** The theme-creator card: 11 color pickers over the token set — Apply saves it to localStorage AND switches to it; Clear removes it. */
function ThemeCreator({ currentCustom, onApply, onClear }: { currentCustom: ThemeDef | null; onApply(theme: ThemeDef): void; onClear(): void }) {
  // The draft state (resyncs whenever the saved custom theme changes from the outside — the reset flow clears it).
  const base = THEMES[0];
  const [draft, setDraft] = React.useState<ThemeDef>(currentCustom ?? { ...base, Id: "custom", Label: "Custom", Dark: false });
  React.useEffect(() => {
    // The outside-change resync (a null currentCustom resets the draft to a fresh base).
    setDraft(currentCustom ?? { ...base, Id: "custom", Label: "Custom", Dark: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the resync reads currentCustom only; THEMES is a static registry.
  }, [currentCustom]);
  // The draft patcher.
  const patch = (key: keyof ThemeDef, value: string | boolean) => setDraft((prev) => ({ ...prev, [key]: value }) as ThemeDef);
  // The token rows (id + label + the token key).
  const tokens: { key: keyof ThemeDef; label: string }[] = [
    { key: "Bg", label: "Background" }, { key: "Surface", label: "Surface" }, { key: "SurfaceHover", label: "Hover" }, { key: "Border", label: "Border" }, { key: "Text", label: "Text" }, { key: "TextMuted", label: "Muted text" }, { key: "Primary", label: "Primary" }, { key: "PrimaryForeground", label: "On-primary" }, { key: "Success", label: "Success" }, { key: "Warning", label: "Warning" }, { key: "Danger", label: "Danger" },
  ];
  // The open flag (the card collapses to one row until opened).
  const [open, setOpen] = React.useState(false);
  if (!open) {
    return (
      <div className="flex items-center gap-2 py-1">
        <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]">
          <Wand2 className="size-3" aria-hidden="true" /> {currentCustom ? "Edit your custom theme" : "Create a custom theme"}…
        </button>
        {currentCustom && (
          <button type="button" onClick={onClear} className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--danger)]" title="Remove the custom theme and fall back to the built-ins">
            <Trash2 className="size-3" aria-hidden="true" /> Remove
          </button>
 )}
      </div>
 );
  }
  return (
    <div className="my-2 rounded border bg-[var(--bg)] p-2.5">
      <div className="mb-1.5 flex items-center gap-2 text-[11px]">
        <Wand2 className="size-3 text-[var(--primary)]" aria-hidden="true" />
        <span className="font-semibold">The custom theme</span>
        <label className="ml-auto flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
          Dark base
          <input type="checkbox" checked={draft.Dark} onChange={(event) => patch("Dark", event.target.checked)} className="size-3 accent-[var(--primary)]" aria-label="Dark base mode" />
        </label>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close the creator" className="text-[10px] text-[var(--text-muted)] hover:text-[var(--text)]">
          ✕
        </button>
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3">
        {tokens.map((token) => (
          <label key={String(token.key)} className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
            <input type="color" value={String(draft[token.key])} onChange={(event) => patch(token.key, event.target.value)} className="h-5 w-8 cursor-pointer rounded border bg-transparent p-0" aria-label={`The ${token.label} token`} />
            {token.label}
          </label>
 ))}
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <button type="button" onClick={() => onApply({ ...draft })} className="rounded border border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)]">
          Apply &amp; save
        </button>
        <span className="text-[10px] text-[var(--text-muted)]">Saved to localStorage as “Custom” — it joins the swatch grid until removed.</span>
      </div>
    </div>
 );
}

/** One segmented choice control (the visual replacement for dropdowns of 2-4 fixed options). */
function Segmented<T extends string>({ value, options, onChange, ariaLabel }: { value: T; options: { value: T; label: string; hint?: string }[]; onChange(value: T): void; ariaLabel: string }) {
  // The radio-group roving index (ArrowLeft/ArrowRight move the selection per the WAI-ARIA radio contract — the old plain-button row promised radios but Tab walked every option and the arrows did nothing).
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const move = (event: React.KeyboardEvent, index: number) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }
    event.preventDefault();
    // The next option (wrapping; arrows keep or MOVE the selection — a radio group selects on move).
    const next = event.key === "ArrowRight" ? (index + 1) % options.length : (index - 1 + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  };
  // The segmented row.
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={ariaLabel}>
      {options.map((option, index) => (
        <button key={option.value} type="button" ref={(node) => { refs.current[index] = node; }} role="radio" aria-checked={value === option.value} tabIndex={value === option.value ? 0 : -1} title={option.hint} onClick={() => onChange(option.value)} onKeyDown={(event) => move(event, index)} className={`rounded border px-3 py-1.5 text-xs transition-colors ${value === option.value ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] font-medium text-[var(--text)]" : "border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"}`}>
          {option.label}
        </button>
 ))}
    </div>
 );
}

/** One theme swatch card (the theme grid entry) — a live preview of the theme's four key colors. */
function ThemeSwatch({ theme, active, onPick }: { theme: (typeof THEMES)[number]; active: boolean; onPick(): void }) {
  // The swatch: bg / surface / primary / border as literal chips.
  return (
    <button type="button" onClick={onPick} title={`${theme.Label} — ${theme.Id}`} aria-pressed={active} className={`group rounded border p-2 text-left transition-colors ${active ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_8%,transparent)]" : "border-[var(--border)] hover:border-[var(--primary)]/60 hover:bg-[var(--surface-hover)]"}`}>
      <div className="flex gap-1">
        <span className="h-6 flex-1 rounded-sm border" style={{ background: theme.Bg, borderColor: theme.Border }} />
        <span className="h-6 flex-1 rounded-sm border" style={{ background: theme.Surface, borderColor: theme.Border }} />
        <span className="h-6 w-4 rounded-sm" style={{ background: theme.Primary }} />
      </div>
      <div className={`mt-1.5 text-[11px] leading-tight ${active ? "font-semibold text-[var(--text)]" : "text-[var(--text-muted)] group-hover:text-[var(--text)]"}`} style={{ wordBreak: "break-word" }}>{theme.Label}</div>
    </button>
 );
}

/** The tab ids. */
const TABS = ["appearance", "accessibility", "interface", "behavior", "performance", "scan", "organization", "notifications", "data", "desktop"] as const;
type Tab = (typeof TABS)[number];

/** The tab display names. */
const TAB_LABELS: Record<Tab, string> = { appearance: "Appearance", accessibility: "Accessibility", interface: "Interface", behavior: "Behavior", performance: "Performance", scan: "Scan", organization: "Organization", notifications: "Notifications", data: "Data", desktop: "Desktop" };

/** The tab icons (every rail row carries its glyph). */
const TAB_ICONS: Record<Tab, React.ComponentType<{ className?: string }>> = { appearance: Palette, accessibility: Accessibility, interface: SlidersHorizontal, behavior: ListTree, performance: Gauge, scan: FolderSearch, organization: Boxes, notifications: Bell, data: Database, desktop: Monitor };

/** One flat search-index entry: every setting row registers here (the search, the results list and the jump all read this index). */
interface SettingIndexEntry {
  /** The stable key (the Row's DOM id is `setting-row-${key}`). */
  key: string;
  /** The owning tab. */
  tab: Tab;
  /** The row label. */
  label: string;
  /** The row hint (searchable too). */
  hint?: string;
  /** The extra search keywords (synonyms the label and hint never carry). */
  keywords?: string;
  /** The current-value reader (the results list shows the live draft value). */
  valueFrom(settings: Settings): string;
}

/** The flat settings index — one entry per row, the single source the search reads. The Desktop tab's rows read through the desktopValueOf seam (the web build says "Desktop app only"; the desktop shell reads its live config). */
function BuildSettingsIndex(strategyLabelOf: (id: string) => string, themeLabelOf: (id: string) => string, desktopValueOf: (key: "port" | "channel" | "gpu" | "angle") => string): SettingIndexEntry[] {
  // The registry.
  const index: SettingIndexEntry[] = [
    { key: "theme", tab: "appearance", label: "Theme", keywords: "theme color dark light swatch skin custom creator", hint: "The swatch grid — click to apply instantly; the creator adds a custom one", valueFrom: (s) => themeLabelOf(s.themeId) },
    { key: "theme-mode", tab: "appearance", label: "Mode", keywords: "mode light dark system", hint: "Light, dark or follow the system", valueFrom: (s) => s.themeMode },
    { key: "font", tab: "appearance", label: "Font family", keywords: "font typeface serif mono rounded", hint: "The interface text family", valueFrom: (s) => s.fontId },
    { key: "text-scale", tab: "appearance", label: "Text scale", keywords: "text scale zoom size", hint: "90% to 130% (clamped on write)", valueFrom: (s) => `${s.textScale}%` },
    { key: "density", tab: "appearance", label: "Density", keywords: "density compact relaxed row height", hint: "Row height across the results table", valueFrom: (s) => s.density },
    { key: "contrast", tab: "accessibility", label: "High contrast", keywords: "contrast accessibility vision a11y", valueFrom: (s) => (s.a11y.highContrast ? "On" : "Off") },
    { key: "color-blind", tab: "accessibility", label: "Color-blind mode", keywords: "color blind deuteranopia protanopia tritanopia", valueFrom: (s) => s.a11y.colorBlindMode },
    { key: "mute-colors", tab: "accessibility", label: "Mute colors", keywords: "muted desaturated colors a11y", valueFrom: (s) => (s.a11y.muteColors ? "On" : "Off") },
    { key: "reading-comfort", tab: "accessibility", label: "Reading comfort tint", keywords: "tint overlay eyes a11y", valueFrom: (s) => (s.a11y.readingComfort ? "On" : "Off") },
    { key: "dyslexia", tab: "accessibility", label: "Dyslexia-friendly font", keywords: "dyslexia font readability a11y", valueFrom: (s) => (s.a11y.dyslexiaFont ? "On" : "Off") },
    { key: "align-numbers", tab: "accessibility", label: "Aligned numbers", keywords: "tabular figures numbers columns", hint: "Tabular figures in tables", valueFrom: (s) => (s.a11y.alignNumbers ? "On" : "Off") },
    { key: "reduce-motion", tab: "accessibility", label: "Reduce motion", keywords: "motion animation vestibular a11y", valueFrom: (s) => (s.a11y.reduceMotion ? "On" : "Off") },
    { key: "large-targets", tab: "accessibility", label: "Large click targets", keywords: "click targets touch hit area a11y", hint: "Minimum 44px hit areas", valueFrom: (s) => (s.a11y.largeTargets ? "On" : "Off") },
    { key: "underline-links", tab: "accessibility", label: "Underline links", keywords: "links underline a11y", valueFrom: (s) => (s.a11y.underlineLinks ? "On" : "Off") },
    { key: "readable-spacing", tab: "accessibility", label: "Readable spacing", keywords: "spacing line height readability a11y", valueFrom: (s) => (s.a11y.readableSpacing ? "On" : "Off") },
    { key: "focus-indicators", tab: "accessibility", label: "Focus indicators", keywords: "focus ring outline indicators a11y", valueFrom: (s) => (s.a11y.focusIndicators ? "On" : "Off") },
    { key: "menu-tooltips", tab: "interface", label: "Menu tooltips", keywords: "tooltip menu title hint menubar", hint: "The title hints on the menu-bar triggers (File, Edit, View…)", valueFrom: (s) => (s.ui.menuTooltips ? "On" : "Off") },
    { key: "hint-tooltips", tab: "interface", label: "Hint tooltips", keywords: "tooltip hint hover quick actions", hint: "The hover cards on the toolbar icon buttons and the menu items", valueFrom: (s) => (s.ui.hintTooltips ? "On" : "Off") },
    { key: "interface-locale", tab: "interface", label: "Interface language", keywords: "language locale i18n spanish french german", hint: "The menubar, the sidebar and the dialog titles render in this locale", valueFrom: (s) => LOCALE_PACKS.find((pack) => pack.Id === s.ui.interfaceLocale)?.Label ?? "English" },
    { key: "toasts", tab: "notifications", label: "Toasts", keywords: "toast notifications corner", hint: "The corner notification cards (turning this off silences non-critical toasts)", valueFrom: (s) => (s.notifications.toasts ? "On" : "Off") },
    { key: "toast-duration", tab: "notifications", label: "Toast duration", keywords: "toast duration dismiss notification card", hint: "How long a notification card stays on screen", valueFrom: (s) => s.ui.toastDuration },
    { key: "clipboard-capacity", tab: "interface", label: "Clipboard history", keywords: "clipboard ring history capacity copies", hint: "How many copied texts the ring keeps", valueFrom: (s) => `${s.ui.clipboardCapacity.toLocaleString()} entries` },
    { key: "confirm-log-clear", tab: "interface", label: "Confirm log clear", keywords: "log clear confirm", hint: "A confirmation before the log window is emptied", valueFrom: (s) => (s.ui.confirmLogClear ? "On" : "Off") },
    { key: "jump-to-results", tab: "interface", label: "Jump to results on finish", keywords: "results tab switch jump scan finish", hint: "Switch to the Results tab when a scan completes", valueFrom: (s) => (s.ui.jumpToResults ? "On" : "Off") },
    { key: "default-strategy", tab: "behavior", label: "Default strategy", keywords: "strategy keeper default select all", hint: "Applied from the Strategies dialog and the Select-all button", valueFrom: (s) => strategyLabelOf(s.behavior.defaultStrategy) },
    { key: "double-click", tab: "behavior", label: "Double-click action", keywords: "double click dblclick expand select", hint: "What a double-click does on a results row", valueFrom: (s) => s.behavior.doubleClickAction },
    { key: "ask-before-leaving", tab: "behavior", label: "Warn before leaving", keywords: "warn leaving navigation guard pending", hint: "A confirmation guard on navigation with pending selection", valueFrom: (s) => (s.behavior.askBeforeLeaving ? "On" : "Off") },
    { key: "workers", tab: "performance", label: "Hash workers", keywords: "workers parallel threads lanes auto governor ramp dynamic", hint: "Worker lanes per hashing stage (auto ramps 1-32 live)", valueFrom: (s) => (s.performance.workerCount === "auto" ? "Auto (1-32, live)" : s.performance.workerCount) },
    { key: "gpu", tab: "performance", label: "GPU acceleration", keywords: "gpu webgpu accelerator shader compute hash graphics card video", hint: "Batched GPU SHA-256 quick checksums when an adapter answers", valueFrom: (s) => (s.performance.gpuHashing === "auto" ? "Auto" : "Off") },
    { key: "overlap", tab: "performance", label: "Overlap hashing with enumeration", keywords: "overlap enumeration streaming pipeline pre-hash parallel walk concurrent multiplex", hint: "Quick checksums hash while the directory walk still enumerates", valueFrom: (s) => (s.performance.overlapEnumeration ? "On" : "Off") },
    { key: "batch", tab: "performance", label: "Enumeration batch", keywords: "batch enumeration yield frame", hint: "Files per frame yield during scans", valueFrom: (s) => String(s.performance.batchSize) },
    { key: "native-limit", tab: "performance", label: "Native hash limit", keywords: "native limit subtle digest", hint: "Files at or below this use the native digest; larger files stream", valueFrom: (s) => `${Math.round(s.performance.largeFileNativeLimit / (1024 * 1024))} MB` },
    { key: "hash-chunk", tab: "performance", label: "Hash chunk", keywords: "chunk stream hash", hint: "The streaming chunk size for large files", valueFrom: (s) => `${Math.round(s.performance.hashChunk / (1024 * 1024))} MB` },
    { key: "quick-hash", tab: "performance", label: "Quick-hash algorithm", keywords: "quick hash algorithm xxhash xxhash64 xxhash32 xxhash3 crc32 md5 sha1 sha256 blake3 fast checksum", hint: "Any of the eight registered algorithms — the picking row and the docs table carry each one's speed, time, commonality and recommendation", valueFrom: (s) => { const algo = FindHashAlgo(s.performance.quickHashAlgo); return algo ? algo.Label : s.performance.quickHashAlgo; } },
    { key: "fast-intermediate", tab: "performance", label: "Fast intermediate tier", keywords: "fast intermediate xxhash tier huge trees", hint: "Quick-colliding candidates hash fully under xxHash64 first; only xxHash64-identical sets reach the confirming SHA-256", valueFrom: (s) => (s.performance.fastIntermediate ? "On" : "Off") },
    { key: "digest-cache", tab: "performance", label: "Persistent digest cache", keywords: "digest cache checksum sha sha256 xxhash dictionary faster rerun validation persistent remember", hint: "The cross-session checksum and SHA-256 dictionary — a re-scan of an unchanged file (same path, size and mtime) reuses its digests instead of re-reading the bytes", valueFrom: (s) => (s.performance.digestCache ? "On" : "Off") },
    { key: "min-size", tab: "scan", label: "Minimum size", keywords: "minimum size floor min", hint: "The default scan floor", valueFrom: (s) => s.scan.minSize },
    { key: "skip-hidden", tab: "scan", label: "Skip hidden files", keywords: "hidden dot git cache", hint: "Dot-prefixed names AND hidden directories (.git, .cache) are pruned whole", valueFrom: (s) => (s.scan.skipHidden ? "On" : "Off") },
    { key: "skip-zero", tab: "scan", label: "Skip zero-byte files", keywords: "zero empty byte files", valueFrom: (s) => (s.scan.skipZero ? "On" : "Off") },
    { key: "exclude", tab: "scan", label: "Default exclude pattern", keywords: "exclude pattern ignore skip node_modules", hint: "Glob-style, comma-separated; root:pattern targets one root", valueFrom: (s) => s.scan.defaultExclude || "(none)" },
    { key: "includes", tab: "scan", label: "Default include pattern", keywords: "include pattern keep only filter", hint: "Glob-style, comma-separated; empty = everything", valueFrom: (s) => s.scan.defaultIncludes || "(everything)" },
    { key: "similar", tab: "scan", label: "Similar matching", keywords: "similar fuzzy near duplicate", hint: "Fuzzy pairs after exact grouping — their wasted bytes are ESTIMATES (marked with ~)", valueFrom: (s) => (s.scan.similar ? "On" : "Off") },
    { key: "score-min", tab: "scan", label: "Minimum similar score", keywords: "score similar threshold", hint: "0–100 (clamped on write)", valueFrom: (s) => String(s.scan.scoreMin) },
    { key: "time-horizon", tab: "scan", label: "Time-similarity horizon", keywords: "time horizon similar days window", hint: "The similar-matching time window in days", valueFrom: (s) => `${s.scan.timeHorizonDays} days` },
    { key: "perceptual-bias", tab: "scan", label: "Perceptual bias", keywords: "perceptual bias dhash image visual weight slider similar blend", hint: "The similar-matching blend: 0 leans on name/size metadata, 50 is the default, 100 lets the image dHash signal dominate", valueFrom: (s) => `${s.scan.perceptualBias} / 100` },
    { key: "verify-bytes", tab: "scan", label: "Byte verification", keywords: "verify bytes compare", hint: "Compare full bytes before reporting exact groups", valueFrom: (s) => (s.scan.verifyBytes ? "On" : "Off") },
    { key: "zip-deflate", tab: "scan", label: "Compress the ZIP export", keywords: "zip deflate compress export archive", hint: "DEFLATE through CompressionStream when available; store-only otherwise", valueFrom: (s) => (s.scan.zipDeflate ? "On" : "Off") },
    { key: "dry-run", tab: "scan", label: "Dry run by default", keywords: "dry run safe preview default", hint: "The disposition wizards open with the dry-run toggle pre-checked", valueFrom: (s) => (s.scan.dryRunDefault ? "On" : "Off") },
    { key: "ephemeral-scan", tab: "scan", label: "Ephemeral scan mode", keywords: "ephemeral incognito privacy trace persist cache checkpoint session", hint: "Skip every persistent write a scan causes — no digest-cache entries, no checkpoints, no session snapshots", valueFrom: (s) => (s.scan.ephemeralScan ? "On" : "Off") },
    { key: "sound", tab: "notifications", label: "Sound", keywords: "sound audio chime", hint: "Plays a short chime on scan completion and dispositions", valueFrom: (s) => (s.notifications.sound ? "On" : "Off") },
    { key: "chime-set", tab: "notifications", label: "Chime set", keywords: "chime theme set gentle alert classic", hint: "The chime flavor when sound is on", valueFrom: (s) => s.notifications.soundTheme },
    { key: "voice", tab: "notifications", label: "Voice announcements", keywords: "voice speech announce", hint: "Speaks the completion summary (Web Speech API)", valueFrom: (s) => (s.notifications.voice ? "On" : "Off") },
    { key: "voice-kind", tab: "notifications", label: "Voice kind", keywords: "voice speech gender male female browser", valueFrom: (s) => s.notifications.voiceKind },
    { key: "voice-speed", tab: "notifications", label: "Voice speed", keywords: "voice speech rate slow fast", valueFrom: (s) => s.notifications.voiceSpeed },
        { key: "webhook-url", tab: "data", label: "Scan-summary webhook", keywords: "webhook dashboard home-lab integration loopback scan summary post", hint: "One loopback POST of the scan summary when a scan completes (empty = never posts; only http://127.0.0.1, http://localhost or http://[::1] URLs are accepted, verified at post time)", valueFrom: (s) => s.integrations.webhookUrl || "Off (empty)" },
{ key: "log-level", tab: "data", label: "Log level floor", keywords: "log level debug warn error", hint: "Entries below this level are hidden in the Log view", valueFrom: (s) => s.logs.level },
    { key: "log-capacity", tab: "data", label: "Log capacity", keywords: "log capacity ring buffer max entries", hint: "Entries kept in the ring buffer", valueFrom: (s) => s.logs.maxEntries.toLocaleString() },
    { key: "autoscroll", tab: "data", label: "Autoscroll the log", keywords: "autoscroll log tail follow", valueFrom: (s) => (s.logs.autoscroll ? "On" : "Off") },
    { key: "history", tab: "data", label: "Operation history", keywords: "operations history audit indexeddb", hint: "Move/Trash/Delete/Restore records live in IndexedDB on this machine", valueFrom: () => "IndexedDB" },
    { key: "desktop-port", tab: "desktop", label: "Desktop server port", keywords: "desktop port serving server shell electron window", hint: "The port the desktop shell serves on (default 3458) — saved to the user-writable config and applied at the next restart", valueFrom: () => desktopValueOf("port") },
    { key: "desktop-channel", tab: "desktop", label: "Update channel", keywords: "desktop update channel stable beta pre-release releases", hint: "Where the desktop release feed looks — Stable tracks the published releases; Beta tracks pre-releases. Saved to the user-writable config", valueFrom: () => desktopValueOf("channel") },
    { key: "desktop-gpu", tab: "desktop", label: "GPU fallback", keywords: "desktop gpu graphics hardware acceleration software rendering drivers broken", hint: "For machines with broken graphics drivers: disable hardware acceleration entirely (software rendering — the most compatible). Applied at the next launch", valueFrom: () => desktopValueOf("gpu") },
    { key: "desktop-angle", tab: "desktop", label: "ANGLE backend", keywords: "desktop angle backend gl d3d11 vulkan swiftshader webgl drivers", hint: "Pick a specific ANGLE backend for broken-driver machines; the default uses the driver's own choice. Applied at the next launch", valueFrom: () => desktopValueOf("angle") },
    { key: "org-jaccard", tab: "organization", label: "Jaccard floor", keywords: "organizer jaccard similarity minhash text fingerprint threshold floor", hint: "The similarity floor for the textual fingerprinting and MinHash-LSH techniques (0.1-0.95)", valueFrom: (s) => s.organization.jaccardFloor.toFixed(2) },
    { key: "org-simhash", tab: "organization", label: "SimHash Hamming ceiling", keywords: "organizer simhash hamming distance bits structural threshold ceiling", hint: "The bit-difference ceiling for the SimHash structural technique (0-24 bits)", valueFrom: (s) => String(s.organization.simhashBits) },
    { key: "org-histogram", tab: "organization", label: "Histogram distance ceiling", keywords: "organizer image color histogram bhattacharyya distance palette threshold ceiling", hint: "The Bhattacharyya distance ceiling for the image color-histogram technique (0.05-0.9)", valueFrom: (s) => s.organization.histogramDistance.toFixed(2) },
    { key: "org-markov", tab: "organization", label: "Markov distance ceiling", keywords: "organizer markov hellinger distance spectral profile byte-flow threshold ceiling", hint: "The Hellinger distance ceiling for the Markov spectral-profile technique (0.05-0.9)", valueFrom: (s) => s.organization.markovDistance.toFixed(2) },
    { key: "org-byte-sample", tab: "organization", label: "Content sample budget", keywords: "organizer sample bytes head budget fingerprint entropy simhash markov magic kb", hint: "The head bytes the fingerprint lanes read per file (2-64 KB)", valueFrom: (s) => `${s.organization.byteSampleKb} KB` },
    { key: "org-text-sample", tab: "organization", label: "Text sample budget", keywords: "organizer text sample characters tokens jaccard minhash words", hint: "The sampled characters the text techniques tokenize (256-16,384)", valueFrom: (s) => s.organization.textSampleChars.toLocaleString() },
    { key: "org-destination", tab: "organization", label: "Destination folder", keywords: "organizer destination folder organized root _Organized default", hint: "The folder inside the granted root the organized trees land in (the organizer dialog can override it per run)", valueFrom: (s) => s.organization.destinationFolder },
    { key: "org-conflict", tab: "organization", label: "Name-conflict policy", keywords: "organizer conflict policy suffix skip overwrite name", hint: "What the organized moves do when the destination already has a same-name file", valueFrom: (s) => s.organization.conflictPolicy },
    { key: "org-dry-run", tab: "organization", label: "Dry run by default", keywords: "organizer dry run safe preview default", hint: "The organizer dialog opens with the dry-run toggle pre-checked", valueFrom: (s) => (s.organization.dryRunDefault ? "On" : "Off") },
  ];
  return index;
}

/** The first-open skeleton (one shaped skeleton per browser session, never on re-opens). */
function SettingsSkeleton() {
  // The shaped blocks (rail + rows).
  return (
    <div className="flex min-h-0 flex-1 animate-pulse" role="status" aria-label="Loading settings">
      {/* The rail-shaped column. */}
      <div className="flex w-full sm:w-52 shrink-0 flex-col gap-2 border-r p-3">
        {TABS.map((id) => (
          <div key={id} className="h-8 rounded bg-[var(--surface-hover)]" />
 ))}
      </div>
      {/* The row-shaped column. */}
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">
        <div className="h-5 w-24 rounded bg-[var(--surface-hover)]" />
        <div className="h-10 w-full rounded bg-[var(--surface-hover)]" />
        <div className="h-10 w-full rounded bg-[var(--surface-hover)] opacity-80" />
        <div className="h-10 w-full rounded bg-[var(--surface-hover)] opacity-60" />
        <div className="h-10 w-2/3 rounded bg-[var(--surface-hover)] opacity-40" />
      </div>
    </div>
 );
}

/** The exported settings dialog. */
/** The committed-on-blur numeric field: typing edits a local draft; the clamped value persists when the field blurs or Enter confirms (the old per-keystroke clamp rewrote "1" to 90 before "100" could ever be typed). The optional decimals row keeps fractional values (the organizer's distributional thresholds) — the historical rows keep their whole-number snap. */
function NumberField({ value, min, max, decimals, onCommit, ariaLabel, className }: { value: number; min: number; max: number; decimals?: number; onCommit(value: number): void; ariaLabel: string; className?: string }) {
  // The local draft (keeps the typed text until the commit).
  const [draft, setDraft] = React.useState(String(value));
  // The external-value sync (a settings import or another surface changing the value refreshes the draft).
  React.useEffect(() => {
    setDraft(String(value));
  }, [value]);
  // The commit: clamp + persist + snap the field to the persisted value.
  const commit = () => {
    // The parsed draft.
    const parsed = Number(draft);
    // The clamped result (an unparseable draft falls back to the current value — the field snaps back; a decimals row rounds to its own precision instead of the whole-number snap).
    const rounded = decimals === undefined ? Math.round(parsed) : Math.round(parsed * 10 ** decimals) / 10 ** decimals;
    const clamped = Number.isFinite(parsed) ? Math.max(min, Math.min(max, rounded)) : value;
    onCommit(clamped);
    setDraft(String(clamped));
  };
  return (
    <Input type="number" min={min} max={max} step={decimals === undefined ? 1 : 10 ** -decimals} value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } if (event.key === "Escape") { event.stopPropagation(); setDraft(String(value)); } }} className={className} aria-label={ariaLabel} />
  );
}

/** The committed-on-blur TEXT field (the string twin of the numeric field): typing edits a local draft; the value persists when the field blurs or Enter confirms, and Escape snaps the draft back to the stored value (a mid-typing settings save never rewrites the field under the user's fingers). */
function TextField({ value, placeholder, onCommit, ariaLabel, className }: { value: string; placeholder?: string; onCommit(value: string): void; ariaLabel: string; className?: string }) {
  // The local draft (keeps the typed text until the commit).
  const [draft, setDraft] = React.useState(value);
  // The external-value sync (a settings import or another surface changing the value refreshes the draft).
  React.useEffect(() => {
    setDraft(value);
  }, [value]);
  // The commit: trim + persist (an empty draft persists as the empty string — the "off" contract the consumer reads).
  const commit = () => {
    const trimmed = draft.trim();
    onCommit(trimmed);
    setDraft(trimmed);
  };
  return (
    <Input type="text" value={draft} placeholder={placeholder} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } if (event.key === "Escape") { event.stopPropagation(); setDraft(value); } }} className={className} aria-label={ariaLabel} />
  );
}

export function SettingsDialog() {
  // The state + actions.
  const ide = useIde();
  // The modal host (the themed confirm replaces window.confirm).
  const modals = useModals();
  // The active tab (remembered).
  const [tab, setTab] = React.useState<Tab>("appearance");
  // The flat search query (the flat-search contract: a non-empty query replaces the tabbed view with the flat results list).
  const [query, setQuery] = React.useState("");
  // The scoped-search flag ("Current tab only" — off by default: the search spans every tab).
  const [searchScoped, setSearchScoped] = React.useState(false);
  // The highlighted row id (the jump-from-search ring, 2s on the mounted row). Only the setter is
  // consumed here — the ring itself is DOM-driven (the class add/remove rides the element).
  const [, setHighlightedRowId] = React.useState<string | null>(null);
  // The content scroll container (the search reads its rows).
  const contentRef = React.useRef<HTMLDivElement>(null);
  // The hidden import input (a real button forwards the click — keyboard users reach Import).
  const importInputRef = React.useRef<HTMLInputElement>(null);
  // The first-open skeleton flag (300ms minimum per the skeleton rule).
  const [showingSkeleton, setShowingSkeleton] = React.useState(false);
  // The skeleton's settle-timer slot (self-managed — see the open effect for why the cleanup never owns it).
  const skeletonTimer = React.useRef<number | null>(null);
  // The custom-theme mirror (the creator edits it live).
  const [customTheme, setCustomTheme] = React.useState<ThemeDef | null>(() => LoadCustomTheme());
  // The search-jump poll owner (cleared on re-jump and on unmount — the old interval kept polling after the dialog closed).
  const jumpPoll = React.useRef<number | null>(null);
  React.useEffect(() => () => { if (jumpPoll.current !== null) { window.clearInterval(jumpPoll.current); } }, []);
  // The strategy label lookup (the index's default-strategy reader names the strategy, not the id).
  const strategyLabelOf = React.useCallback((id: string): string => STRATEGIES.find((strategy) => strategy.Id === id)?.Label ?? id, []);
  // The theme label lookup (the search results show the HUMAN label — the raw id like "catppuccin-mocha" is a key, not a value the user picked).
  const themeLabelOf = React.useCallback((id: string): string => FindTheme(id)?.Label ?? id, []);
  // The desktop-shell bridge (null in the plain browser — the Desktop tab degrades to placeholders, exactly like the plain web build).
  const desktopBridge = React.useMemo(() => GetDesktopBridge(), []);
  // The digest-cache entry count (the Persistent digest cache row's stats line — read when the dialog opens, refreshed after a clear).
  const [digestCount, setDigestCount] = React.useState<number | null>(null);
  // The desktop-shell config snapshot (loaded when the dialog opens inside the Electron shell).
  const [desktopConfig, setDesktopConfig] = React.useState<DesktopShellConfig | null>(null);
  // The port field draft (committed on Apply — a draft never mid-edit snaps the field).
  const [desktopPortDraft, setDesktopPortDraft] = React.useState("3458");
  React.useEffect(() => {
    // The desktop-config load (only inside the shell, only while the dialog is open).
    if (!ide.settingsOpen || !desktopBridge) {
      return undefined;
    }
    let cancelled = false;
    void desktopBridge.getDesktopConfig().then((read) => {
      if (cancelled || !read?.Ok || !read.Config) {
        return;
      }
      setDesktopConfig(read.Config);
      setDesktopPortDraft(String(read.Config.Port));
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [ide.settingsOpen, desktopBridge]);
  // The digest-cache count load (the stats line reads the live store — only while the dialog is open; the Clear button refreshes it).
  React.useEffect(() => {
    if (!ide.settingsOpen) {
      return undefined;
    }
    let cancelled = false;
    void DigestCacheEntryCount().then((count) => {
      if (!cancelled) {
        setDigestCount(count);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ide.settingsOpen]);
  // The digest-cache clear flow (a confirmation guards it — the next scan re-hashes everything it served, so a stray click must never empty the dictionary).
  const clearDigestCache = () => {
    const countLabel = digestCount === null ? "" : `${digestCount.toLocaleString()} `;
    void modals.Confirm("Clear the digest cache", `Forget the ${countLabel}remembered digest${digestCount === 1 ? "" : "s"}? Results never change — the next scan re-hashes everything instead of reusing the dictionary.`, { destructive: true, confirmLabel: "Clear the cache" }).then((confirmed) => {
      if (!confirmed) {
        return;
      }
      void ClearDigestCache().then((cleared) => {
        setDigestCount(0);
        ide.Toast(cleared > 0 ? `Cleared ${cleared.toLocaleString()} remembered digests — the next scan re-hashes everything.` : "The digest cache was already empty.", "success", "Digest cache cleared");
      });
    });
  };
  // The desktop value reader (the flat-search results list shows the live values — the web build names the desktop-only contract).
  const desktopValueOf = React.useCallback((key: "port" | "channel" | "gpu" | "angle"): string => {
    if (!desktopBridge || !desktopConfig) {
      return "Desktop app only";
    }
    if (key === "port") {
      return String(desktopConfig.Port);
    }
    if (key === "channel") {
      return desktopConfig.UpdateChannel === "beta" ? "Beta" : "Stable";
    }
    if (key === "gpu") {
      return desktopConfig.GpuDisabled ? "Software rendering" : "Driver default";
    }
    return desktopConfig.AngleBackend || "Driver default";
  }, [desktopBridge, desktopConfig]);
  // The flat index (memoized over the label lookups and the desktop reader only — the entries read the live draft through valueFrom).
  const settingsIndex = React.useMemo(() => BuildSettingsIndex(strategyLabelOf, themeLabelOf, desktopValueOf), [strategyLabelOf, themeLabelOf, desktopValueOf]);
  // The open effect.
  React.useEffect(() => {
    // The tab restore + query reset + the session-skeleton + the status-chip jump target.
    if (ide.settingsOpen) {
      // The jump target (a footer/status affordance named its row — consumed here so a later open starts fresh).
      const target = ide.settingsTarget;
      if (target) {
        ide.ClearSettingsTarget();
      }
      // The target's index entry (an unknown key falls back to the plain open below).
      const targetEntry = target ? settingsIndex.find((entry) => entry.key === target) ?? null : null;
      if (targetEntry) {
        // The target wins over the remembered tab (the click promised to land ON its row).
        setTab(targetEntry.tab);
        try { localStorage.setItem("dupexam.settings.lastTab", targetEntry.tab); } catch { /* Storage unavailable — the tab choice stays session-only. */ }
        setQuery("");
        setSearchScoped(false);
        ArmRowHighlight(targetEntry.key);
      } else {
        // The first-run guard: the VERY FIRST run always opens the dialog on the FIRST tab — Appearance — but never over a just-consumed JUMP TARGET (the target's own tab write persists below, and the effect's ClearSettingsTarget re-run would otherwise force Appearance back over it — the status chips' promised jumps landed on the wrong tab on every fresh install).
        let firstRunEver = false;
        try {
          firstRunEver = !localStorage.getItem(WIZARD_DONE_KEY);
        } catch {
          // Storage unavailable (privacy modes) — the default tab stays.
        }
        try {
          const last = localStorage.getItem("dupexam.settings.lastTab") as Tab | null;
          if (last && TABS.includes(last)) {
            setTab(last);
          } else if (firstRunEver) {
            setTab("appearance");
          }
        } catch {
          // Storage unavailable (privacy modes) — the session default tab stays.
        }
        setQuery("");
        setSearchScoped(false);
        setHighlightedRowId(null);
      }
      if (!SKELETON_SHOWN_ONCE) {
        SKELETON_SHOWN_ONCE = true;
        setShowingSkeleton(true);
        // The SELF-MANAGED settle timer (never the effect's return cleanup): the target branch calls ClearSettingsTarget — a provider setState that re-renders with settingsTarget=null and re-runs THIS effect — and the returned cleanup cleared the pending timer mid-flight, leaving showingSkeleton=true with nothing left to flip it back (the stuck first-open skeleton). The timer fires on its own, re-arms cleanly and drains on unmount through the ref below.
        if (skeletonTimer.current !== null) {
          window.clearTimeout(skeletonTimer.current);
        }
        skeletonTimer.current = window.setTimeout(() => {
          skeletonTimer.current = null;
          setShowingSkeleton(false);
        }, 350);
      }
      return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the open effect reads the target/index/highlight helper only; ide itself is wider than needed.
  }, [ide.settingsOpen, ide.settingsTarget]);
  // The skeleton timer's unmount drain (the dialog unmounts before the 350ms settle — the flag never strands true).
  React.useEffect(() => () => { if (skeletonTimer.current !== null) { window.clearTimeout(skeletonTimer.current); skeletonTimer.current = null; } }, []);
  // The tab persistence.
  const switchTab = (next: Tab) => {
    // The tab switch + persist.
    setTab(next);
    try { localStorage.setItem("dupexam.settings.lastTab", next); } catch { /* Storage unavailable — the tab choice stays session-only. */ }
  };
  // The settings = ide.settings alias.
  const settings = ide.settings;
  // The a11y patch helper.
  const a11y = (patch: Partial<typeof settings.a11y>) => ide.UpdateSettings({ a11y: { ...settings.a11y, ...patch } });
  // The interface patch helper.
  const ui = (patch: Partial<typeof settings.ui>) => ide.UpdateSettings({ ui: { ...settings.ui, ...patch } });
  // The flat search results (label + hint, case-insensitive, deduplicated per row; the scope narrows to the active tab).
  const searchResults = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return [];
    }
    return settingsIndex.filter((entry) => {
      // The scoped search: the active tab only when toggled.
      if (searchScoped && entry.tab !== tab) {
        return false;
      }
      const inLabel = entry.label.toLowerCase().includes(needle);
      const inHint = entry.hint ? entry.hint.toLowerCase().includes(needle) : false;
      const inKeywords = entry.keywords ? entry.keywords.toLowerCase().includes(needle) : false;
      const inTab = TAB_LABELS[entry.tab].toLowerCase().includes(needle);
      return inLabel || inHint || inKeywords || inTab;
    });
  }, [query, searchScoped, tab, settingsIndex]);
  // The jump-bar sections (chips for the ACTIVE tab's section headers, scroll-spy on click).
  const jumpSections = React.useMemo(() => {
    // The static section map per tab (id + label).
    const map: Record<Tab, { id: string; label: string }[]> = {
      appearance: [{ id: "appearance-sec-theme", label: "Theme" }, { id: "appearance-sec-type", label: "Type & density" }],
      accessibility: [{ id: "accessibility-sec-visual", label: "Visual" }, { id: "accessibility-sec-motion", label: "Interaction" }],
      interface: [{ id: "interface-sec-tooltips", label: "Tooltips" }, { id: "interface-sec-language", label: "Language" }, { id: "interface-sec-notifications", label: "Cards & history" }],
      behavior: [{ id: "behavior-sec-actions", label: "Actions" }],
      performance: [{ id: "performance-sec-workers", label: "Hashing" }],
      scan: [{ id: "scan-sec-filters", label: "Filters" }, { id: "scan-sec-matching", label: "Matching" }],
      organization: [{ id: "organization-sec-thresholds", label: "Thresholds" }, { id: "organization-sec-samples", label: "Samples" }, { id: "organization-sec-contract", label: "Destination" }],
      notifications: [{ id: "notifications-sec-channels", label: "Channels" }, { id: "notifications-sec-voice", label: "Voice" }],
      data: [{ id: "data-sec-log", label: "Log" }, { id: "data-sec-history", label: "History" }],
      desktop: [{ id: "desktop-sec-shell", label: "Shell" }],
    };
    return map[tab];
  }, [tab]);
  // The Ctrl+Enter save chord (Enter in any input inside the dialog commits Save — the same affordance the footer button carries).
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && ide.settingsOpen) {
        // The nested-overlay handoff: a confirm/alert modal or a Radix dropdown floating OVER the settings dialog owns the key first (a Ctrl+Enter typed inside such an overlay — e.g. the footer's discard confirm — previously saved-and-closed the settings dialog UNDERNEATH it mid-interaction, leaving the confirm orphaned over a dead surface).
        if (document.documentElement.dataset.modalOpen === "1" || document.querySelector("[data-radix-popper-content-wrapper], [role='menu'][data-state='open'], [role='listbox'][data-state='open']")) {
          return;
        }
        event.preventDefault();
        ide.CloseSettings();
        ide.Toast("Settings saved — every change is already persisted locally.", "success", "Saved");
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the chord reads the open flag and the two actions only; ide itself is wider than needed.
  }, [ide.settingsOpen]);
  // The jump click (scrolls the section header into view inside the content column).
  const jumpTo = (id: string) => () => {
    contentRef.current?.querySelector(`#${id}`)?.scrollIntoView({ block: "start", behavior: document.documentElement.dataset.motion === "reduced" ? "auto" : "smooth" });
  };
  // The row-highlight poll: rings the target row once it mounts (the tab swap can take a beat — the poll waits up to 2s; the shared poll owner lets a later jump replace an in-flight one cleanly).
  const ArmRowHighlight = (rowKey: string) => {
    setHighlightedRowId(rowKey);
    // The row poll (the first sighting scrolls it into view and arms the real 2s clear; the
    // tick counter replaces Date.now — the render path stays pure).
    const rowDomId = `setting-row-${rowKey}`;
    let ticks = 0;
    // The previous jump's poll is cleared first (its 2s timeout used to strip the SECOND jump's highlight early).
    if (jumpPoll.current !== null) {
      window.clearInterval(jumpPoll.current);
    }
    const poll = window.setInterval(() => {
      const el = document.getElementById(rowDomId);
      ticks += 1;
      if (!el && ticks < 25) {
        return;
      }
      window.clearInterval(poll);
      jumpPoll.current = null;
      if (el) {
        el.scrollIntoView({ block: "center", behavior: document.documentElement.dataset.motion === "reduced" ? "auto" : "smooth" });
        el.classList.add("settings-row-highlight");
        window.setTimeout(() => {
          el.classList.remove("settings-row-highlight");
          setHighlightedRowId(null);
        }, 2000);
      } else {
        // Never mounted (a renamed/removed row) — drop the flag so a later jump isn't blocked.
        setHighlightedRowId(null);
      }
    }, 80);
    jumpPoll.current = poll;
  };
  // The search jump: switch the tab, clear the query, then ring the target row once it mounts (the tab swap can take a beat — the poll waits up to 2s).
  const jumpToSetting = (entry: SettingIndexEntry) => {
    setTab(entry.tab);
    try { localStorage.setItem("dupexam.settings.lastTab", entry.tab); } catch { /* Storage unavailable — the tab choice stays session-only. */ }
    setSearchScoped(false);
    setQuery("");
    ArmRowHighlight(entry.key);
  };
  // The theme lists (the registry + the custom entry — the swatch grid and the counters agree).
  const themes = AllThemes();
  return (
    <Dialog open={ide.settingsOpen} onOpenChange={(open) => !open && ide.CloseSettings()}>
      {/* The FIXED height: the dialog never resizes between tabs; only the content column scrolls; the content pushes to the top. */}
      <DialogContent className="flex h-[82dvh] max-h-[82dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="shrink-0 border-b px-6 py-4 pr-12">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="size-4 shrink-0 text-[var(--primary)]" aria-hidden="true" />
            <DialogTitle className="text-lg">Settings</DialogTitle>
            {/* The "Stored locally" subheader badge. */}
            <span className="hidden shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)] sm:inline-flex" title="Every change applies instantly and is stored in this browser's localStorage — nothing leaves this machine.">
              <HardDriveDownload className="size-3" aria-hidden="true" />
              Stored locally
            </span>
          </div>
          <DialogDescription className="mt-1">Every change applies instantly and is stored in this browser's localStorage — nothing leaves this machine.</DialogDescription>
        </DialogHeader>
        {/* The search strip: a FULL-WIDTH relative box with the magnifier INSIDE it on the left and the Clear chip inside on the right; the scope checkbox and the live match count ride on their own line BELOW the box. */}
        <div className="shrink-0 space-y-2 border-b px-6 py-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search settings — across every tab…" className="h-9 w-full pl-8 pr-16 text-sm" aria-label="Search settings" onKeyDown={(event) => { if (event.key === "Escape" && query) { event.stopPropagation(); setQuery(""); } }} />
            {query && (
              <Button variant="ghost" size="sm" className="absolute right-1 top-1/2 h-7 -translate-y-1/2 px-2 text-xs" onClick={() => setQuery("")} aria-label="Clear the search">
                Clear
              </Button>
 )}
          </div>
          <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
            <label className="flex shrink-0 cursor-pointer select-none items-center gap-1.5">
              <input type="checkbox" className="size-3 accent-[var(--primary)]" checked={searchScoped} onChange={(event) => setSearchScoped(event.target.checked)} />
              Current tab only
            </label>
            {query.trim() && (
              <span className="shrink-0 tabular">
                {searchResults.length} match{searchResults.length === 1 ? "" : "es"}{searchScoped ? ` in ${TAB_LABELS[tab]}` : " across all tabs"}
              </span>
 )}
          </div>
        </div>
        {/* The vertical tab body: the rail and the content share one surface; ONLY the content column scrolls (the rail stays fixed — the unified vertical-rail contract). */}
        <div className="flex min-h-0 flex-1">
          {showingSkeleton ? (
            <SettingsSkeleton />
 ) : query.trim() ? (
            /* The flat results list (a non-empty query replaces the tabbed view — the flat-search contract; the top padding keeps the first result clear of the search bar's border — the row and the border never touch). */
            <div className="dupexam-scroll min-h-0 flex-1 px-6 pb-6 pt-4">
              {searchResults.length === 0 ? (
                <div className="py-8 text-center text-sm text-[var(--text-muted)]">No settings match “{query}”.</div>
 ) : (
                <div className="space-y-1">
                  {searchResults.map((entry) => (
                    <button key={`${entry.tab}-${entry.key}`} type="button" onClick={() => jumpToSetting(entry)} className="group flex w-full items-center justify-between gap-3 rounded border border-transparent px-3 py-2 text-left transition-colors hover:border-[var(--border)] hover:bg-[var(--surface-hover)]">
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <CornerDownLeft className="size-3 shrink-0 text-[var(--text-muted)] opacity-0 group-hover:opacity-100" aria-hidden="true" />
                        <div className="min-w-0">
                          <div className="truncate text-sm text-[var(--text)]">{entry.label}</div>
                          {entry.hint && <div className="truncate text-[11px] text-[var(--text-muted)]">{entry.hint}</div>}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="max-w-56 truncate rounded bg-[var(--surface-hover)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-muted)]" title={entry.valueFrom(settings)}>{entry.valueFrom(settings)}</span>
                        <span className="shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-medium uppercase tracking-wider text-[var(--text-muted)]">{TAB_LABELS[entry.tab]}</span>
                      </div>
                    </button>
 ))}
                </div>
 )}
            </div>
 ) : (
            <Tabs value={tab} onValueChange={(value) => switchTab(value as Tab)} className="flex min-h-0 flex-1 flex-row gap-0">
              {/* The vertical rail (the accent left border on the active row, full-height border-r — the sidebar and the content area share the same background and radius). */}
              {/* The rail collapses to a wrapping chip row below sm (a fixed 224px rail once left ~70px of content width on a 375px phone — every control overflowed to an unreachable horizontal scroll). */}
              <TabsList className="flex w-full shrink-0 flex-wrap items-start justify-start gap-1 self-stretch border-b bg-transparent p-2 sm:w-56 sm:flex-nowrap sm:flex-col sm:border-b-0 sm:border-r">
                {TABS.map((id) => {
                  // The rail icon.
                  const Icon = TAB_ICONS[id];
                  return (
                    <TabsTrigger key={id} value={id} className="h-9 w-full flex-none justify-start rounded-md border-l-2 border-transparent px-3 text-sm data-[state=active]:border-l-[var(--primary)] data-[state=active]:bg-[var(--surface-hover)]">
                      <Icon className="size-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                      {TAB_LABELS[id]}
                    </TabsTrigger>
 );
                })}
              </TabsList>
              {/* The tab contents (the column pushes to the top; the ONLY scrollable region). */}
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                {/* The jump bar (the active tab's sections). */}
                <div className="flex shrink-0 items-stretch gap-1 border-b px-4 py-1.5" role="navigation" aria-label="Settings sections">
                  <ListTree className="size-3 shrink-0 self-center text-[var(--text-muted)]" aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                    {jumpSections.map((section) => (
                      <button key={section.id} type="button" onClick={jumpTo(section.id)} className="shrink-0 whitespace-nowrap rounded border px-2.5 py-0.5 text-[10px] font-medium leading-4 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text)]" aria-label={`Jump to ${section.label}`}>
                        {section.label}
                      </button>
 ))}
                  </div>
                </div>
                <div ref={contentRef} className="dupexam-scroll min-h-0 flex-1 px-6 py-2">
                  <TabsContent value="appearance" className="mt-0 self-start">
                    <Section id="appearance-sec-theme" title="Theme">
                      <Row id="setting-row-theme" label="Theme" wide hint={`${themes.length} themes${customTheme ? " (incl. your custom one)" : ""} — click a swatch to apply it instantly`} keywords="theme color dark light swatch skin custom creator">
                        <div className="grid w-full grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-5">
                          {themes.map((theme) => (
                            <ThemeSwatch key={theme.Id} theme={theme} active={settings.themeId === theme.Id} onPick={() => ide.UpdateSettings({ themeId: theme.Id })} />
 ))}
                        </div>
                      </Row>
                      <ThemeCreator currentCustom={customTheme} onApply={(theme) => { SaveCustomTheme(theme); ide.UpdateSettings({ themeId: theme.Id }); setCustomTheme(theme); }} onClear={() => { ClearCustomTheme(); setCustomTheme(null); }} />
                      <Row id="setting-row-theme-mode" label="Mode" hint="Light, dark or follow the system" keywords="mode light dark system">
                        <Segmented value={settings.themeMode} onChange={(value) => ide.UpdateSettings({ themeMode: value })} ariaLabel="Theme mode" options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System", hint: "Follows the OS setting" }]} />
                      </Row>
                    </Section>
                    <Section id="appearance-sec-type" title="Type & density">
                      <Row id="setting-row-font" label="Font family" hint="The interface text family" keywords="font typeface serif mono rounded">
                        <Segmented value={settings.fontId} onChange={(value) => ide.UpdateSettings({ fontId: value })} ariaLabel="Font family" options={[{ value: "system", label: "System" }, { value: "mono", label: "Mono" }, { value: "serif", label: "Serif" }, { value: "rounded", label: "Rounded" }]} />
                      </Row>
                      <Row id="setting-row-text-scale" label="Text scale" hint="90% to 130% (clamped on write)" keywords="text scale zoom size">
                        <NumberField value={settings.textScale} min={90} max={130} onCommit={(value) => ide.UpdateSettings({ textScale: value })} ariaLabel="Text scale percent" className="h-8 w-24" />
                      </Row>
                      <Row id="setting-row-density" label="Density" hint="Row height across the results table (compact 28px / default 34px / relaxed 42px)" keywords="density compact relaxed row height">
                        <Segmented value={settings.density} onChange={(value) => ide.UpdateSettings({ density: value })} ariaLabel="Table density" options={[{ value: "compact", label: "Compact", hint: "28px rows" }, { value: "default", label: "Default", hint: "34px rows" }, { value: "relaxed", label: "Relaxed", hint: "42px rows" }]} />
                      </Row>
                    </Section>
                  </TabsContent>
                  <TabsContent value="accessibility" className="mt-0 self-start">
                    <Section id="accessibility-sec-visual" title="Visual">
                      <Row id="setting-row-contrast" label="High contrast">
                        <LabeledSwitch checked={settings.a11y.highContrast} onCheckedChange={(checked) => a11y({ highContrast: checked })} />
                      </Row>
                      <Row id="setting-row-color-blind" label="Color-blind mode">
                        <Pick value={settings.a11y.colorBlindMode} onChange={(value) => a11y({ colorBlindMode: value })} options={[{ value: "none", label: "None" }, { value: "deuteranopia", label: "Deuteranopia" }, { value: "protanopia", label: "Protanopia" }, { value: "tritanopia", label: "Tritanopia" }]} />
                      </Row>
                      <Row id="setting-row-mute-colors" label="Mute colors">
                        <LabeledSwitch checked={settings.a11y.muteColors} onCheckedChange={(checked) => a11y({ muteColors: checked })} />
                      </Row>
                      <Row id="setting-row-reading-comfort" label="Reading comfort tint">
                        <LabeledSwitch checked={settings.a11y.readingComfort} onCheckedChange={(checked) => a11y({ readingComfort: checked })} />
                      </Row>
                      <Row id="setting-row-dyslexia" label="Dyslexia-friendly font">
                        <LabeledSwitch checked={settings.a11y.dyslexiaFont} onCheckedChange={(checked) => a11y({ dyslexiaFont: checked })} />
                      </Row>
                      <Row id="setting-row-align-numbers" label="Aligned numbers" hint="Tabular figures in tables">
                        <LabeledSwitch checked={settings.a11y.alignNumbers} onCheckedChange={(checked) => a11y({ alignNumbers: checked })} />
                      </Row>
                    </Section>
                    <Section id="accessibility-sec-motion" title="Interaction">
                      <Row id="setting-row-reduce-motion" label="Reduce motion">
                        <LabeledSwitch checked={settings.a11y.reduceMotion} onCheckedChange={(checked) => a11y({ reduceMotion: checked })} />
                      </Row>
                      <Row id="setting-row-large-targets" label="Large click targets" hint="Minimum 44px hit areas">
                        <LabeledSwitch checked={settings.a11y.largeTargets} onCheckedChange={(checked) => a11y({ largeTargets: checked })} />
                      </Row>
                      <Row id="setting-row-underline-links" label="Underline links">
                        <LabeledSwitch checked={settings.a11y.underlineLinks} onCheckedChange={(checked) => a11y({ underlineLinks: checked })} />
                      </Row>
                      <Row id="setting-row-readable-spacing" label="Readable spacing">
                        <LabeledSwitch checked={settings.a11y.readableSpacing} onCheckedChange={(checked) => a11y({ readableSpacing: checked })} />
                      </Row>
                      <Row id="setting-row-focus-indicators" label="Focus indicators">
                        <LabeledSwitch checked={settings.a11y.focusIndicators} onCheckedChange={(checked) => a11y({ focusIndicators: checked })} />
                      </Row>
                    </Section>
                  </TabsContent>
                  <TabsContent value="interface" className="mt-0 self-start">
                    <Section id="interface-sec-tooltips" title="Tooltips">
                      <Row id="setting-row-menu-tooltips" label="Menu tooltips" hint="The title hints on the menu-bar triggers (File, Edit, View…)" keywords="tooltip menu title hint menubar">
                        <LabeledSwitch checked={settings.ui.menuTooltips} onCheckedChange={(checked) => ui({ menuTooltips: checked })} />
                      </Row>
                      <Row id="setting-row-hint-tooltips" label="Hint tooltips" hint="The hover cards on the toolbar icon buttons and the menu items" keywords="tooltip hint hover quick actions">
                        <LabeledSwitch checked={settings.ui.hintTooltips} onCheckedChange={(checked) => ui({ hintTooltips: checked })} />
                      </Row>
                    </Section>
                    <Section id="interface-sec-language" title="Language">
                      <Row id="setting-row-interface-locale" label="Interface language" hint="The menubar, the sidebar and the dialog titles render in this locale (the phased translation — every string the pack omits falls back to English; the engine's reports stay English-first)" keywords="language locale i18n spanish french german español français deutsch interface">
                        <Pick value={settings.ui.interfaceLocale} ariaLabel="Interface language" options={LOCALE_PACKS.map((pack) => ({ value: pack.Id, label: pack.Label }))} onChange={(value) => ui({ interfaceLocale: value })} />
                      </Row>
                    </Section>
                    <Section id="interface-sec-notifications" title="Cards & history">
                      <Row id="setting-row-clipboard-capacity" label="Clipboard history" hint="How many copied texts the ring keeps" keywords="clipboard ring history capacity copies">
                        <Segmented value={(["5", "10", "25"] as const).includes(String(settings.ui.clipboardCapacity) as "5" | "10" | "25") ? String(settings.ui.clipboardCapacity) as "5" | "10" | "25" : "10"} onChange={(value) => ui({ clipboardCapacity: Number(value) as 5 | 10 | 25 })} ariaLabel="Clipboard history capacity" options={[{ value: "5", label: "5" }, { value: "10", label: "10" }, { value: "25", label: "25" }]} />
                      </Row>
                      <Row id="setting-row-confirm-log-clear" label="Confirm log clear" hint="A confirmation before the log window is emptied" keywords="log clear confirm">
                        <LabeledSwitch checked={settings.ui.confirmLogClear} onCheckedChange={(checked) => ui({ confirmLogClear: checked })} />
                      </Row>
                      <Row id="setting-row-jump-to-results" label="Jump to results on finish" hint="Switch to the Results tab when a scan completes" keywords="results tab switch jump scan finish">
                        <LabeledSwitch checked={settings.ui.jumpToResults} onCheckedChange={(checked) => ui({ jumpToResults: checked })} />
                      </Row>
                    </Section>
                  </TabsContent>
                  <TabsContent value="behavior" className="mt-0 self-start">
                    <Section id="behavior-sec-actions" title="Actions">
                      <Row id="setting-row-default-strategy" label="Default strategy" hint="The Select-all technique, and the strategy the menus and the toolbar picker stay synchronized on" keywords="strategy keeper default select all">
                        <Pick value={settings.behavior.defaultStrategy} onChange={(value) => ide.UpdateSettings({ behavior: { ...settings.behavior, defaultStrategy: value } })} options={STRATEGIES.map((strategy) => ({ value: strategy.Id, label: strategy.Label, group: STRATEGY_CATEGORIES.find((category) => category.Id === strategy.Category)?.Label }))} ariaLabel="Default strategy" />
                      </Row>
                      <Row id="setting-row-double-click" label="Double-click action" hint="What a double-click does on a results row" keywords="double click dblclick expand select">
                        <Segmented value={settings.behavior.doubleClickAction} onChange={(value) => ide.UpdateSettings({ behavior: { ...settings.behavior, doubleClickAction: value } })} ariaLabel="Double-click action" options={[{ value: "Expand", label: "Expand group" }, { value: "Select", label: "Select member" }]} />
                      </Row>
                      <Row id="setting-row-ask-before-leaving" label="Warn before leaving" hint="A confirmation guard on navigation with pending selection">
                        <LabeledSwitch checked={settings.behavior.askBeforeLeaving} onCheckedChange={(checked) => ide.UpdateSettings({ behavior: { ...settings.behavior, askBeforeLeaving: checked } })} />
                      </Row>
                    </Section>
                  </TabsContent>
                  <TabsContent value="performance" className="mt-0 self-start">
                    <Section id="performance-sec-workers" title="Hashing">
                      <Row id="setting-row-workers" label="Hash workers" hint="Worker lanes per hashing stage. Auto starts modest and ramps the live count between 1 and 32 while the scan works (the footer chip shows the live figure); a pinned number holds its lane count for the whole scan" keywords="workers parallel threads lanes auto governor ramp dynamic">
                        <Segmented value={settings.performance.workerCount} onChange={(value) => ide.UpdateSettings({ performance: { ...settings.performance, workerCount: value } })} ariaLabel="Hash worker count" options={[{ value: "auto", label: "Auto" }, { value: "1", label: "1" }, { value: "2", label: "2" }, { value: "4", label: "4" }, { value: "8", label: "8" }, { value: "16", label: "16" }, { value: "32", label: "32" }]} />
                      </Row>
                      <Row id="setting-row-gpu" label="GPU acceleration" hint="Auto probes the machine's WebGPU adapter ONCE per session (a 12-second timeout races a wedged driver, and every later scan reuses the warm worker's cached handshake — no second probe) and hashes the SHA-256 quick checksums in batched GPU dispatches (one dispatch covers up to 256 files) — the fast, full and verify stages always run on the CPU lanes, and a machine without a usable adapter falls back to the CPU lanes (the scan card names the reason in its GPU accelerator panel row)" keywords="gpu webgpu accelerator shader compute hash graphics card video">
                        <Segmented value={settings.performance.gpuHashing} onChange={(value) => ide.UpdateSettings({ performance: { ...settings.performance, gpuHashing: value } })} ariaLabel="GPU acceleration" options={[{ value: "auto", label: "Auto" }, { value: "off", label: "Off" }]} />
                      </Row>
                      <Row id="setting-row-overlap" label="Overlap hashing with enumeration" hint="Quick checksums start hashing WHILE the directory walk still enumerates: every size-colliding candidate feeds the shared worker pool from the moment its size class gains a second member, so the quick stage starts near-finished when the walk ends (the GPU lane serves the SHA-256 jobs the same way). Off restores the strictly staged pipeline — walk the whole tree first, then hash" keywords="overlap enumeration streaming pipeline pre-hash parallel walk concurrent multiplex">
                        <Switch checked={settings.performance.overlapEnumeration} onCheckedChange={(checked) => ide.UpdateSettings({ performance: { ...settings.performance, overlapEnumeration: checked } })} aria-label="Overlap hashing with enumeration" title="On: the quick hashes ride the same worker pool while the walk still runs (the Scan card's pre-hashed row and the completion log name how many landed during the walk)" />
                      </Row>
                      <Row id="setting-row-batch" label="Enumeration batch" hint="Files per frame yield during scans (500–10000, clamped on write)" keywords="batch enumeration yield frame">
                        <NumberField value={settings.performance.batchSize} min={500} max={10000} onCommit={(value) => ide.UpdateSettings({ performance: { ...settings.performance, batchSize: value } })} ariaLabel="Enumeration batch size" className="h-8 w-28" />
                      </Row>
                      <Row id="setting-row-native-limit" label="Native hash limit" hint="Files at or below this use the native digest; larger files stream" keywords="native limit subtle digest">
                        <Pick value={String(settings.performance.largeFileNativeLimit)} onChange={(value) => ide.UpdateSettings({ performance: { ...settings.performance, largeFileNativeLimit: Number(value) } })} options={[{ value: "1048576", label: "1 MB" }, { value: "8388608", label: "8 MB" }, { value: "33554432", label: "32 MB" }, { value: "134217728", label: "128 MB" }]} ariaLabel="Native hash limit" />
                      </Row>
                      <Row id="setting-row-hash-chunk" label="Hash chunk" hint="The streaming chunk size for large files (1–64 MB, clamped on write)" keywords="chunk stream hash">
                        <NumberField value={settings.performance.hashChunk / (1024 * 1024)} min={1} max={64} onCommit={(mb) => ide.UpdateSettings({ performance: { ...settings.performance, hashChunk: mb * 1024 * 1024 } })} ariaLabel="Streaming hash chunk in MB" className="h-8 w-28" />
                      </Row>
                      <Row id="setting-row-quick-hash" label="Quick-hash algorithm" hint={HashAlgoHint(settings.performance.quickHashAlgo)} keywords="quick hash algorithm xxhash xxhash64 xxhash32 xxhash3 crc32 md5 sha1 sha256 blake3 fast checksum" wide>
                        <div className="w-full space-y-2">
                          {/* The picker — the eight-algorithm list (one source: the hash-algos registry). */}
                          <Pick value={settings.performance.quickHashAlgo} onChange={(value) => ide.UpdateSettings({ performance: { ...settings.performance, quickHashAlgo: value } })} options={HASH_ALGORITHMS.map((algo) => ({ value: algo.Id, label: algo.Label }))} ariaLabel="Quick-hash algorithm" />
                          {/* The auto pros/cons subheader — the selected algorithm's facts (bits · speed · time · commonality · recommendation) plus one honest pros line and one cons line, re-rendered the moment a new algorithm is picked. */}
                          {(() => {
                            const algo = FindHashAlgo(settings.performance.quickHashAlgo);
                            if (!algo) {
                              return null;
                            }
                            const chips = HashAlgoChips(settings.performance.quickHashAlgo);
                            return (
                              <div className="rounded border bg-[var(--bg)] p-2 text-[11px] leading-relaxed" data-testid="quick-hash-subheader">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="rounded-full bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] px-2 py-0.5 font-medium text-[var(--primary)]">{chips.Bits}</span>
                                  <span className="rounded-full bg-[var(--surface-hover)] px-2 py-0.5">{chips.Speed}</span>
                                  <span className="rounded-full bg-[var(--surface-hover)] px-2 py-0.5">{chips.Common}</span>
                                  <span className="rounded-full bg-[color-mix(in_srgb,var(--success)_12%,transparent)] px-2 py-0.5 font-medium text-[var(--success)]" title={algo.Recommendation}>{chips.Recommended}</span>
                                </div>
                                <p className="mt-1.5 text-[var(--text-muted)]">Time: {algo.TimeClass}.</p>
                                <p className="mt-1 text-[var(--success)]">Pros: {algo.Pros.join(" · ")}</p>
                                <p className="mt-1 text-[var(--warning)]">Cons: {algo.Cons.join(" · ")}</p>
                                <p className="mt-1 text-[var(--text-muted)]">The confirming full digest stays SHA-256 regardless of this pick — the recovery-manifest integrity contract never changes.</p>
                              </div>
                            );
                          })()}
                        </div>
                      </Row>
                      <Row id="setting-row-fast-intermediate" label="Fast intermediate tier" hint="Quick-colliding candidates hash fully under xxHash64 first; only xxHash64-identical sets reach the confirming SHA-256" keywords="fast intermediate xxhash tier huge trees">
                        <LabeledSwitch checked={settings.performance.fastIntermediate} onCheckedChange={(checked) => ide.UpdateSettings({ performance: { ...settings.performance, fastIntermediate: checked } })} />
                      </Row>
                      <Row id="setting-row-digest-cache" label="Persistent digest cache" hint="The cross-session checksum and SHA-256 dictionary: every computed digest is remembered by its file path, and a re-scan of an unchanged file — the same path, the same size AND the same mtime — reuses it instead of re-reading the bytes. A changed file re-hashes as if never cached, and the byte-verification stage always reads real bytes" keywords="digest cache checksum sha sha256 xxhash dictionary faster rerun validation persistent remember" wide>
                        <div className="w-full space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] leading-relaxed text-[var(--text-muted)]" title="The remembered paths in the dictionary (the bounded store evicts the oldest entries first at 250,000)">
                              {digestCount === null ? "Reading the dictionary…" : `${digestCount.toLocaleString()} remembered path${digestCount === 1 ? "" : "s"}`}
                            </span>
                            <div className="flex items-center gap-2">
                              <Button variant="outline" size="sm" disabled={digestCount !== null && digestCount === 0} onClick={clearDigestCache} title="Forget every remembered digest — a confirmation opens first; the next scan re-hashes everything">
                                <Trash2 className="size-3.5" /> Clear the cache
                              </Button>
                              <Switch checked={settings.performance.digestCache} onCheckedChange={(checked) => ide.UpdateSettings({ performance: { ...settings.performance, digestCache: checked } })} aria-label="Persistent digest cache" title="Off: every scan computes every digest from the real bytes (the dictionary still clears through the button)" />
                            </div>
                          </div>
                        </div>
                      </Row>
                    </Section>
                  </TabsContent>
                  <TabsContent value="scan" className="mt-0 self-start">
                    <Section id="scan-sec-filters" title="Filters">
                      <Row id="setting-row-min-size" label="Minimum size" hint="The default scan floor — the same spaced unit forms the sidebar’s unit list writes (0 B, 512 KB, 1.5 MB)" keywords="minimum size floor min">
                        <Input value={settings.scan.minSize} onChange={(event) => ide.UpdateSettings({ scan: { ...settings.scan, minSize: event.target.value } })} className="h-8 w-28" aria-label="Minimum size floor" />
                      </Row>
                      <Row id="setting-row-skip-hidden" label="Skip hidden files" hint="Dot-prefixed names AND hidden directories (.git, .cache) are pruned whole" keywords="hidden dot git cache">
                        <LabeledSwitch checked={settings.scan.skipHidden} onCheckedChange={(checked) => ide.UpdateSettings({ scan: { ...settings.scan, skipHidden: checked } })} />
                      </Row>
                      <Row id="setting-row-skip-zero" label="Skip zero-byte files">
                        <LabeledSwitch checked={settings.scan.skipZero} onCheckedChange={(checked) => ide.UpdateSettings({ scan: { ...settings.scan, skipZero: checked } })} />
                      </Row>
                      <Row id="setting-row-exclude" label="Default exclude pattern" hint="Glob-style, comma-separated; a plain name matches a whole folder or file name; root:pattern targets one root" keywords="exclude pattern ignore skip node_modules" wide>
                        <MultiPickField value={settings.scan.defaultExclude} items={EXCLUDE_ITEMS} allLabel="Clears every exclusion tick — new scans skip nothing" placeholder="{node_modules,.git}" ariaLabel="Default exclude pattern" onCommit={(next) => ide.UpdateSettings({ scan: { ...settings.scan, defaultExclude: next } })} />
                      </Row>
                      <Row id="setting-row-includes" label="Default include pattern" hint="Glob-style, comma-separated; empty = everything; root:pattern targets one root" keywords="include pattern keep only filter">
                        <Input value={settings.scan.defaultIncludes} onChange={(event) => ide.UpdateSettings({ scan: { ...settings.scan, defaultIncludes: event.target.value } })} className="h-8 w-56" aria-label="Default include pattern" />
                      </Row>
                    </Section>
                    <Section id="scan-sec-matching" title="Matching">
                      <Row id="setting-row-similar" label="Similar matching" hint="Fuzzy pairs after exact grouping — their wasted bytes are ESTIMATES (marked with ~)" keywords="similar fuzzy near duplicate">
                        <LabeledSwitch checked={settings.scan.similar} onCheckedChange={(checked) => ide.UpdateSettings({ scan: { ...settings.scan, similar: checked } })} />
                      </Row>
                      <Row id="setting-row-score-min" label="Minimum similar score" hint="0–100 (clamped on write)" keywords="score similar threshold">
                        <NumberField value={settings.scan.scoreMin} min={0} max={100} onCommit={(value) => ide.UpdateSettings({ scan: { ...settings.scan, scoreMin: value } })} ariaLabel="Minimum similar score" className="h-8 w-24" />
                      </Row>
                      <Row id="setting-row-time-horizon" label="Time-similarity horizon" hint="The similar-matching time window in days (1–3650, clamped on write)" keywords="time horizon similar days window">
                        <NumberField value={settings.scan.timeHorizonDays} min={1} max={3650} onCommit={(value) => ide.UpdateSettings({ scan: { ...settings.scan, timeHorizonDays: value } })} ariaLabel="Time-similarity horizon in days" className="h-8 w-24" />
                      </Row>
                      <Row id="setting-row-perceptual-bias" label="Perceptual bias" hint="The similar-matching blend: 0 leans on name/size metadata, 50 is the default, 100 lets the image dHash signal dominate (text corpora keep a metadata floor — the blend never collapses to pixels alone; applies to the NEXT scan, clamped on write)" keywords="perceptual bias dhash image visual weight slider similar blend">
                        <div className="flex items-center gap-3">
                          <input type="range" min={0} max={100} step={5} value={settings.scan.perceptualBias} aria-label="Perceptual bias (0 metadata, 100 pixels)" className="h-8 w-36 accent-[var(--primary)]" onChange={(event) => ide.UpdateSettings({ scan: { ...settings.scan, perceptualBias: Number(event.currentTarget.value) } })} />
                          <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]" aria-hidden="true">{settings.scan.perceptualBias}</span>
                        </div>
                      </Row>
                      <Row id="setting-row-verify-bytes" label="Byte verification" hint="Compare full bytes before reporting exact groups" keywords="verify bytes compare">
                        <LabeledSwitch checked={settings.scan.verifyBytes} onCheckedChange={(checked) => ide.UpdateSettings({ scan: { ...settings.scan, verifyBytes: checked } })} />
                      </Row>
                      <Row id="setting-row-zip-deflate" label="Compress the ZIP export" hint={`DEFLATE through the browser's CompressionStream when available (${typeof CompressionStream === "function" ? "supported here" : "not supported here"}); store-only otherwise`} keywords="zip deflate compress export archive">
                        <LabeledSwitch checked={settings.scan.zipDeflate} onCheckedChange={(checked) => ide.UpdateSettings({ scan: { ...settings.scan, zipDeflate: checked } })} />
                      </Row>
                      <Row id="setting-row-dry-run" label="Dry run by default" hint="The disposition wizards open with the dry-run toggle pre-checked" keywords="dry run safe preview default">
                        <LabeledSwitch checked={settings.scan.dryRunDefault} onCheckedChange={(checked) => ide.UpdateSettings({ scan: { ...settings.scan, dryRunDefault: checked } })} />
                      </Row>
                      <Row id="setting-row-ephemeral-scan" label="Ephemeral scan mode" hint="Skip every persistent write a scan causes — no digest-cache entries, no scan checkpoints, no session snapshots; nothing about the scanned tree remains in storage after the app closes. Recovery manifests for dispositions you explicitly run are still written (data safety outranks the preference)" keywords="ephemeral incognito privacy trace persist cache checkpoint session">
                        <LabeledSwitch checked={settings.scan.ephemeralScan} onCheckedChange={(checked) => ide.UpdateSettings({ scan: { ...settings.scan, ephemeralScan: checked } })} />
                      </Row>
                    </Section>
                  </TabsContent>
                  <TabsContent value="organization" className="mt-0 self-start">
                    <Section id="organization-sec-thresholds" title="The technique thresholds">
                      <Row id="setting-row-org-jaccard" label="Jaccard floor" hint="The similarity floor for Textual Fingerprinting and MinHash-LSH Text Signatures (0.10-0.95; the organizer's slider overrides it per run)" keywords="organizer jaccard similarity minhash text fingerprint threshold floor">
                        <NumberField value={settings.organization.jaccardFloor} min={0.1} max={0.95} decimals={2} onCommit={(value) => ide.UpdateSettings({ organization: { ...settings.organization, jaccardFloor: value } })} ariaLabel="The Jaccard similarity floor" className="h-8 w-24" />
                      </Row>
                      <Row id="setting-row-org-simhash" label="SimHash Hamming ceiling" hint="The bit-difference ceiling for SimHash Structural Similarity (0-24 bits; the organizer's slider overrides it per run)" keywords="organizer simhash hamming distance bits structural threshold ceiling">
                        <NumberField value={settings.organization.simhashBits} min={0} max={24} onCommit={(value) => ide.UpdateSettings({ organization: { ...settings.organization, simhashBits: value } })} ariaLabel="The SimHash Hamming ceiling in bits" className="h-8 w-24" />
                      </Row>
                      <Row id="setting-row-org-histogram" label="Histogram distance ceiling" hint="The Bhattacharyya distance ceiling for Image Color Histograms (0.05-0.90; the organizer's slider overrides it per run)" keywords="organizer image color histogram bhattacharyya distance palette threshold ceiling">
                        <NumberField value={settings.organization.histogramDistance} min={0.05} max={0.9} decimals={2} onCommit={(value) => ide.UpdateSettings({ organization: { ...settings.organization, histogramDistance: value } })} ariaLabel="The histogram distance ceiling" className="h-8 w-24" />
                      </Row>
                      <Row id="setting-row-org-markov" label="Markov distance ceiling" hint="The Hellinger distance ceiling for Markov Spectral Profiles (0.05-0.90; the organizer's slider overrides it per run)" keywords="organizer markov hellinger distance spectral profile byte-flow threshold ceiling">
                        <NumberField value={settings.organization.markovDistance} min={0.05} max={0.9} decimals={2} onCommit={(value) => ide.UpdateSettings({ organization: { ...settings.organization, markovDistance: value } })} ariaLabel="The Markov distance ceiling" className="h-8 w-24" />
                      </Row>
                    </Section>
                    <Section id="organization-sec-samples" title="The sample budgets">
                      <Row id="setting-row-org-byte-sample" label="Content sample budget" hint="The head bytes every fingerprint lane reads per file (2-64 KB — the entropy, SimHash, Markov, magic-byte and metadata analyses all read the same one sample)" keywords="organizer sample bytes head budget fingerprint entropy simhash markov magic kb">
                        <NumberField value={settings.organization.byteSampleKb} min={2} max={64} onCommit={(value) => ide.UpdateSettings({ organization: { ...settings.organization, byteSampleKb: value } })} ariaLabel="The content sample budget in KB" className="h-8 w-24" />
                      </Row>
                      <Row id="setting-row-org-text-sample" label="Text sample budget" hint="The sampled characters the text techniques tokenize into word sets (256-16,384)" keywords="organizer text sample characters tokens jaccard minhash words">
                        <NumberField value={settings.organization.textSampleChars} min={256} max={16384} onCommit={(value) => ide.UpdateSettings({ organization: { ...settings.organization, textSampleChars: value } })} ariaLabel="The text sample budget in characters" className="h-8 w-24" />
                      </Row>
                    </Section>
                    <Section id="organization-sec-contract" title="The destination contract">
                      <Row id="setting-row-org-destination" label="Destination folder" hint="The folder inside the granted root the organized trees land in (the organizer dialog can override it per run)" keywords="organizer destination folder organized root _Organized default">
                        <Input value={settings.organization.destinationFolder} onChange={(event) => ide.UpdateSettings({ organization: { ...settings.organization, destinationFolder: event.target.value } })} className="h-8 w-40 font-mono text-xs" aria-label="The organizer's destination folder" />
                      </Row>
                      <Row id="setting-row-org-conflict" label="Name-conflict policy" hint="What an organized move does when the destination already has a same-name file" keywords="organizer conflict policy suffix skip overwrite name">
                        <Segmented value={settings.organization.conflictPolicy} onChange={(value) => ide.UpdateSettings({ organization: { ...settings.organization, conflictPolicy: value } })} ariaLabel="The organizer's name-conflict policy" options={[{ value: "suffix", label: "Suffix", hint: "name (1).ext" }, { value: "skip", label: "Skip", hint: "stays put" }, { value: "overwrite", label: "Overwrite", hint: "destination wins" }]} />
                      </Row>
                      <Row id="setting-row-org-dry-run" label="Dry run by default" hint="The organizer dialog opens with the dry-run toggle pre-checked" keywords="organizer dry run safe preview default">
                        <LabeledSwitch checked={settings.organization.dryRunDefault} onCheckedChange={(checked) => ide.UpdateSettings({ organization: { ...settings.organization, dryRunDefault: checked } })} />
                      </Row>
                    </Section>
                  </TabsContent>
                  <TabsContent value="notifications" className="mt-0 self-start">
                    <Section id="notifications-sec-channels" title="Channels">
                      <Row id="setting-row-toasts" label="Toasts" hint="The corner notification cards (turning this off silences non-critical toasts)" keywords="toast notifications corner">
                        <LabeledSwitch checked={settings.notifications.toasts} onCheckedChange={(checked) => ide.UpdateSettings({ notifications: { ...settings.notifications, toasts: checked } })} />
                      </Row>
                      <Row id="setting-row-toast-duration" label="Toast duration" hint="How long a notification card stays on screen (the Toasts switch above gates the cards themselves)" keywords="toast duration dismiss notification card">
                        <Segmented value={settings.ui.toastDuration} onChange={(value) => ui({ toastDuration: value })} ariaLabel="Toast duration" options={[{ value: "short", label: "Short", hint: "2.6s" }, { value: "normal", label: "Normal", hint: "5.2s" }, { value: "long", label: "Long", hint: "9s" }]} />
                      </Row>
                      <Row id="setting-row-sound" label="Sound" hint="Plays a short chime on scan completion and dispositions" keywords="sound audio chime">
                        <LabeledSwitch checked={settings.notifications.sound} onCheckedChange={(checked) => ide.UpdateSettings({ notifications: { ...settings.notifications, sound: checked } })} />
                      </Row>
                      <Row id="setting-row-chime-set" label="Chime set" hint="The chime flavor when sound is on" keywords="chime theme set gentle alert classic">
                        <Segmented value={settings.notifications.soundTheme} onChange={(value) => ide.UpdateSettings({ notifications: { ...settings.notifications, soundTheme: value } })} ariaLabel="Chime set" options={[{ value: "classic", label: "Classic", hint: "The two-tone sine" }, { value: "gentle", label: "Gentle", hint: "A soft triad" }, { value: "alert", label: "Alert", hint: "A brisk square pulse" }]} />
                      </Row>
                    </Section>
                    <Section id="notifications-sec-voice" title="Voice">
                      <Row id="setting-row-voice" label="Voice announcements" hint="Speaks the completion summary (Web Speech API)" keywords="voice speech announce">
                        <LabeledSwitch checked={settings.notifications.voice} onCheckedChange={(checked) => ide.UpdateSettings({ notifications: { ...settings.notifications, voice: checked } })} />
                      </Row>
                      <Row id="setting-row-voice-kind" label="Voice kind">
                        <Segmented value={settings.notifications.voiceKind} onChange={(value) => ide.UpdateSettings({ notifications: { ...settings.notifications, voiceKind: value } })} ariaLabel="Voice kind" options={[{ value: "browser", label: "Browser default" }, { value: "female", label: "Female" }, { value: "male", label: "Male" }]} />
                      </Row>
                      <Row id="setting-row-voice-speed" label="Voice speed">
                        <Segmented value={settings.notifications.voiceSpeed} onChange={(value) => ide.UpdateSettings({ notifications: { ...settings.notifications, voiceSpeed: value } })} ariaLabel="Voice speed" options={[{ value: "slow", label: "Slow" }, { value: "normal", label: "Normal" }, { value: "fast", label: "Fast" }]} />
                      </Row>
                    </Section>
                  </TabsContent>
                  <TabsContent value="data" className="mt-0 self-start">
                    <Section id="data-sec-log" title="Log">
                      <Row id="setting-row-log-level" label="Log level floor" hint="Entries below this level are hidden in the Log view" keywords="log level debug warn error">
                        <Pick value={settings.logs.level} onChange={(value) => ide.UpdateSettings({ logs: { ...settings.logs, level: value } })} options={[{ value: "debug", label: "Debug" }, { value: "info", label: "Info" }, { value: "warn", label: "Warnings" }, { value: "error", label: "Errors" }]} ariaLabel="Log level floor" />
                      </Row>
                      <Row id="setting-row-log-capacity" label="Log capacity" hint="Entries kept in the ring buffer (500–20000, clamped on write)" keywords="log capacity ring buffer max entries">
                        <NumberField value={settings.logs.maxEntries} min={500} max={20000} onCommit={(value) => ide.UpdateSettings({ logs: { ...settings.logs, maxEntries: value } })} ariaLabel="Log capacity" className="h-8 w-28" />
                      </Row>
                      <Row id="setting-row-autoscroll" label="Autoscroll the log">
                        <LabeledSwitch checked={settings.logs.autoscroll} onCheckedChange={(checked) => ide.UpdateSettings({ logs: { ...settings.logs, autoscroll: checked } })} />
                      </Row>
                    </Section>
                    <Section id="data-sec-history" title="History">
                      <Row id="setting-row-history" label="Operation history" hint="Move/Trash/Delete/Restore records live in IndexedDB on this machine" keywords="operations history audit indexeddb">
                        <span className="text-xs text-[var(--text-muted)]">{ide.operations.length.toLocaleString()} records — see Tools ▸ Operation history</span>
                      </Row>
                    </Section>
                    <Section id="data-sec-integrations" title="Integrations">
                      {/* The loopback scan-summary webhook — the row the search index always pointed at but the tab never rendered (a search hit jumped to a row that did not exist, and the schema's knob was unreachable from the UI). The field commits on blur/Enter; an empty value never posts anything. */}
                      <Row id="setting-row-webhook-url" label="Scan-summary webhook" hint="One loopback POST of the scan summary when a scan completes — desktop build only; empty (Off) never posts. Only http://127.0.0.1, http://localhost or http://[::1] URLs are accepted, verified at post time — a remote endpoint is refused in the main process, so the summary never leaves the machine" keywords="webhook dashboard home-lab integration loopback scan summary post">
                        <TextField value={settings.integrations.webhookUrl} placeholder="http://localhost:9090/scan-summary (empty = Off)" onCommit={(value) => ide.UpdateSettings({ integrations: { ...settings.integrations, webhookUrl: value } })} ariaLabel="Scan-summary webhook URL (loopback only)" className="h-8 w-72 font-mono text-xs" />
                      </Row>
                    </Section>
                  </TabsContent>
                  {/* The Desktop tab (the shell rows): inside the Electron shell the port / update-channel / GPU-fallback picks write dupexam-desktop.json through the preload bridge and apply at the next launch; the plain browser names the desktop-only contract instead of a dead control. */}
                  <TabsContent value="desktop" className="mt-0 self-start">
                    <Section id="desktop-sec-shell" title="Shell">
                      <Row id="setting-row-desktop-port" label="Desktop server port" hint={desktopBridge ? `The port the desktop shell serves on (default 3458, auto-incremented when busy). Saved to the user-writable config — RESTART the app after changing it; the running server keeps its resolved port.${desktopConfig?.Source ? ` Config source: ${desktopConfig.Source}.` : ""}` : "The serving port setting exists only in the DupeXam desktop app — the web build's port belongs to whoever runs the server."} keywords="desktop port serving server shell electron window">
                        {desktopBridge ? (
                          <div className="flex items-center gap-1.5">
                            <Input value={desktopPortDraft} onChange={(event) => setDesktopPortDraft(event.target.value)} inputMode="numeric" className="h-8 w-24 font-mono text-xs" aria-label="Desktop server port" />
                            <Button variant="outline" size="sm" className="h-8 px-3 text-xs" onClick={() => {
                              // The port validation (1024-65535, whole numbers only).
                              const parsed = Number(desktopPortDraft);
                              if (!Number.isInteger(parsed) || parsed < 1024 || parsed > 65535) {
                                ide.Toast("Pick a port between 1024 and 65535.", "danger", "Invalid port");
                                return;
                              }
                              void desktopBridge.setDesktopConfig({ Port: parsed }).then((read) => {
                                if (read?.Ok) {
                                  setDesktopConfig((prev) => (prev ? { ...prev, Port: parsed } : prev));
                                  ide.Toast(`Port ${parsed} saved — restart the DupeXam desktop app for the new port to take effect.`, "success", "Port saved — restart to apply");
                                } else {
                                  ide.Toast(read?.Message ?? "The pick was not saved — try again.", "danger", "Port not saved");
                                }
                              }).catch(() => ide.Toast("The pick was not saved — try again.", "danger", "Port not saved"));
                            }}>
                              Apply
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-[var(--text-muted)]">Desktop app only</span>
                        )}
                      </Row>
                      <Row id="setting-row-desktop-channel" label="Update channel" hint={desktopBridge ? "Where the desktop release feed looks — Stable tracks the published releases; Beta tracks pre-releases. Saved to the user-writable config and read by the release tooling at the next launch." : "The update-channel pick exists only in the DupeXam desktop app."} keywords="desktop update channel stable beta pre-release releases">
                        {desktopBridge && desktopConfig ? (
                          <Segmented value={desktopConfig.UpdateChannel} onChange={(value) => {
                            setDesktopConfig((prev) => (prev ? { ...prev, UpdateChannel: value } : prev));
                            void desktopBridge.setDesktopConfig({ UpdateChannel: value }).then((read) => {
                              if (read?.Ok) {
                                ide.Toast(read.Message ?? "Saved — applied at the next launch.", "success", "Update channel saved");
                              } else {
                                ide.Toast(read?.Message ?? "The pick was not saved — try again.", "danger", "Channel not saved");
                              }
                            }).catch(() => ide.Toast("The pick was not saved — try again.", "danger", "Channel not saved"));
                          }} ariaLabel="Update channel" options={[{ value: "stable", label: "Stable", hint: "The published releases" }, { value: "beta", label: "Beta", hint: "Pre-release builds" }]} />
                        ) : (
                          <span className="text-xs text-[var(--text-muted)]">Desktop app only</span>
                        )}
                      </Row>
                      <Row id="setting-row-desktop-gpu" label="GPU fallback" hint={desktopBridge ? "For machines with broken graphics drivers: disable hardware acceleration entirely (software rendering — the most compatible). Applied at the next launch; the default uses the driver's own choice." : "The GPU-fallback rows exist only in the DupeXam desktop app."} keywords="desktop gpu graphics hardware acceleration software rendering drivers broken">
                        {desktopBridge && desktopConfig ? (
                          <button type="button" aria-pressed={desktopConfig.GpuDisabled} onClick={() => {
                            // The GPU toggle (the strongest fallback — the ANGLE pick is the alternative below).
                            const next = !desktopConfig.GpuDisabled;
                            setDesktopConfig((prev) => (prev ? { ...prev, GpuDisabled: next } : prev));
                            void desktopBridge.setDesktopConfig({ GpuDisabled: next }).then((read) => {
                              if (read?.Ok) {
                                ide.Toast(read.Message ?? "Saved — applied at the next launch.", "success", "GPU fallback saved");
                              } else {
                                ide.Toast(read?.Message ?? "The pick was not saved — try again.", "danger", "GPU fallback not saved");
                              }
                            }).catch(() => ide.Toast("The pick was not saved — try again.", "danger", "GPU fallback not saved"));
                          }} className={`rounded border px-3 py-1.5 text-xs transition-colors ${desktopConfig.GpuDisabled ? "border-[var(--warning)]/60 bg-[color-mix(in_srgb,var(--warning)_15%,transparent)] font-medium text-[var(--warning)]" : "border-[var(--border)] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]"}`}>
                            {desktopConfig.GpuDisabled ? "Software rendering (on)" : "Disable GPU"}
                          </button>
                        ) : (
                          <span className="text-xs text-[var(--text-muted)]">Desktop app only</span>
                        )}
                      </Row>
                      <Row id="setting-row-desktop-angle" label="ANGLE backend" hint={desktopBridge ? "Pick a specific ANGLE backend for broken-driver machines; the default uses the driver's own choice. Applied at the next launch — the pick is ignored while software rendering is on above." : "The ANGLE backend pick exists only in the DupeXam desktop app."} keywords="desktop angle backend gl d3d11 vulkan swiftshader webgl drivers">
                        {desktopBridge && desktopConfig ? (
                          <Segmented value={desktopConfig.AngleBackend} onChange={(value) => {
                            setDesktopConfig((prev) => (prev ? { ...prev, AngleBackend: value } : prev));
                            void desktopBridge.setDesktopConfig({ AngleBackend: value }).then((read) => {
                              if (read?.Ok) {
                                ide.Toast(read.Message ?? "Saved — applied at the next launch.", "success", "ANGLE backend saved");
                              } else {
                                ide.Toast(read?.Message ?? "The pick was not saved — try again.", "danger", "Backend not saved");
                              }
                            }).catch(() => ide.Toast("The pick was not saved — try again.", "danger", "Backend not saved"));
                          }} ariaLabel="ANGLE backend" options={[{ value: "", label: "Default", hint: "The driver's own choice" }, { value: "gl", label: "GL" }, { value: "d3d11", label: "D3D11" }, { value: "vulkan", label: "Vulkan" }, { value: "swiftshader", label: "SwiftShader", hint: "The CPU rasterizer" }]} />
                        ) : (
                          <span className="text-xs text-[var(--text-muted)]">Desktop app only</span>
                        )}
                      </Row>
                      <p className="px-3 pb-1 text-[11px] leading-relaxed text-[var(--text-muted)]">{desktopBridge ? "Every pick writes the user-writable dupexam-desktop.json through the desktop bridge — no elevation needed — and applies at the next launch. The GPU rows exist for machines with broken graphics drivers; leave them default otherwise." : "DupeXam also runs as a desktop app for Windows, macOS and Linux — the OS trash, the reveal-in-folder shortcut and native file paths live there. The shell settings above apply only inside that build."}</p>
                    </Section>
                  </TabsContent>
                </div>
              </div>
            </Tabs>
 )}
        </div>
        {/* The footer: Export / Import / Reset LEFT, Save RIGHT. */}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t bg-[var(--surface)] px-6 py-3">
          <Button variant="outline" size="sm" onClick={() => DownloadText("dupexam-settings.json", ide.ExportSettingsText(), "application/json")}>
            <Download className="size-3.5" /> Export
          </Button>
          {/* The import: a REAL focusable button forwarding to a hidden input (keyboard users reach it — the old label wrapper was unfocusable). */}
          <Button variant="outline" size="sm" onClick={() => importInputRef.current?.click()}>
            <Upload className="size-3.5" /> Import…
          </Button>
          <input ref={importInputRef} type="file" accept=".json" className="hidden" tabIndex={-1} aria-hidden="true" onChange={async (event) => {
            // The picked file import.
            const file = event.target.files?.[0];
            if (!file) {
              return;
            }
            try {
              const text = await file.text();
              if (!ide.ImportSettingsText(text)) {
                ide.Toast("That file is not a valid settings document.", "danger", "Import failed");
              }
            } catch {
              ide.Toast("The file could not be read.", "danger", "Import failed");
            }
            // The input reset (picking the same file twice must re-fire the change).
            event.target.value = "";
          }} />
          <Button variant="destructive" size="sm" onClick={() => {
            // The modal-host confirm (never window.confirm). The custom theme clears with the rest.
            void modals.Confirm("Reset settings", "Reset every setting to its default? This cannot be undone.", { destructive: true, confirmLabel: "Reset" }).then((confirmed) => {
              if (confirmed) {
                ide.ResetSettingsAll();
                setCustomTheme(null);
                ide.Toast("Settings restored to defaults.", "success", "Reset");
              }
            });
          }}>
            <RotateCcw className="size-3.5" /> Reset
          </Button>
          {/* The Save button (right): closes with a confirmation toast (settings already save on every change — the button confirms and closes). */}
          <Button size="sm" className="ml-auto" onClick={() => {
            // The save + close (the settings already persist per change — the button confirms and closes).
            ide.CloseSettings();
            ide.Toast("Settings saved — every change is already persisted locally.", "success", "Saved");
          }}>
            <Save className="size-3.5" /> Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
 );
}

/** One first-open flag shared by every mount (the session-scoped skeleton switch). */
let SKELETON_SHOWN_ONCE = false;
