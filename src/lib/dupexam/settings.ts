/** The settings schema: defaults, load/save, migrations and the apply step. */
import { SETTINGS_KEY } from "./config";
import { SetInterfaceLocale } from "./strings";
import { Logger } from "./logger";
import { ThemeFamilyOf } from "./themes";
import type { QuickHashAlgoId } from "./hash-algos";

/** The settings shape. */
export interface Settings {
  /** The schema version. */
  settingsSchemaVersion: number;
  /** The interface theme id. */
  themeId: string;
  /** The theme mode. */
  themeMode: "light" | "dark" | "system";
  /** The interface font family. */
  fontId: "system" | "mono" | "serif" | "rounded";
  /** The text scale percent (90-130). */
  textScale: number;
  /** The density. */
  density: "compact" | "default" | "relaxed";
  /** The accessibility switches. */
  a11y: {
    highContrast: boolean;
    reduceMotion: boolean;
    colorBlindMode: "none" | "deuteranopia" | "protanopia" | "tritanopia";
    dyslexiaFont: boolean;
    largeTargets: boolean;
    underlineLinks: boolean;
    readableSpacing: boolean;
    alignNumbers: boolean;
    muteColors: boolean;
    focusIndicators: boolean;
    readingComfort: boolean;
  };
  /** The interface chrome switches (every hint, tooltip and timing the workbench owns). */
  ui: {
    /** The menubar trigger tooltips (the title attributes on File/Edit/View/…). */
    menuTooltips: boolean;
    /** The right-cluster hint tooltips and the menu-item titles. */
    hintTooltips: boolean;
    /** How long a toast card stays on screen. */
    toastDuration: "short" | "normal" | "long";
    /** The clipboard-history ring capacity. */
    clipboardCapacity: 5 | 10 | 25;
    /** A confirmation before the log window is cleared. */
    confirmLogClear: boolean;
    /** Switch to the Results tab when a scan finishes. */
    jumpToResults: boolean;
    /** The interface locale (the phased UI-chrome i18n: "en" | "es" | "fr" | "de" — the menubar, the sidebar and the dialog titles render through the locale pack; every key the pack omits falls back to English). */
    interfaceLocale: "en" | "es" | "fr" | "de";
  };
  /** The behavior switches. */
  behavior: {
    defaultStrategy: string;
    doubleClickAction: "Expand" | "Select";
    askBeforeLeaving: boolean;
  };
  /** The performance knobs. */
  performance: {
    workerCount: string;
    batchSize: number;
    largeFileNativeLimit: number;
    hashChunk: number;
    /** The quick-hash algorithm — any of the eight registered algorithms (hash-algos.ts is the registry: xxHash64, xxHash32, xxHash3, CRC-32, MD5, SHA-1, SHA-256, BLAKE3); the confirming full digest stays SHA-256 regardless. */
    quickHashAlgo: QuickHashAlgoId;
    /** The full xxHash64 intermediate tier: quick-colliding candidates hash fully under xxHash64 first; only xxHash64-identical sets reach the confirming SHA-256. */
    fastIntermediate: boolean;
    /** The persistent digest cache: the cross-session checksum/SHA dictionary (keyed by path, validated by size + mtime + the root's disk path) — a re-scan of an unchanged tree skips the digests it already earned. */
    digestCache: boolean;
    /** The GPU accelerator: "auto" probes WebGPU at scan start and routes the SHA-256 quick checksums through batched GPU dispatches when an adapter answers (the CPU lanes carry everything otherwise — and always carry the fast/full/verify stages); "off" never spawns the probe. */
    gpuHashing: "auto" | "off";
    /** The enumeration overlap: quick checksums hash WHILE the directory walk still enumerates (the size-colliding candidates feed the shared pool from every enumeration batch, so the quick stage starts near-finished when the walk ends); off restores the strictly staged pipeline. */
    overlapEnumeration: boolean;
  };
  /** The scan defaults. */
  scan: {
    minSize: string;
    skipHidden: boolean;
    skipZero: boolean;
    similar: boolean;
    scoreMin: number;
    /** The time-similarity horizon in days (the similar-matching window). */
    timeHorizonDays: number;
    /** The perceptual-bias slider for the similar-matching blend (0-100): 0 leans on name/size metadata, 50 is the historical default, 100 lets the perceptual dHash signal dominate. See SimilarAnalyzer.PerceptualBiasFromSlider for the exact mapping. */
    perceptualBias: number;
    verifyBytes: boolean;
    defaultExclude: string;
    /** The default include pattern (empty = everything). */
    defaultIncludes: string;
    /** The ZIP export compression: store-only (fast, ~50% larger) or deflate (smaller, when the browser exposes CompressionStream). */
    zipDeflate: boolean;
    /** The dry-run default for the disposition wizards: render the exact destination paths without moving anything. */
    dryRunDefault: boolean;
    /** The ephemeral scan mode: ON skips every persistent write a scan causes — no digest-cache sink, no IndexedDB checkpoint, no session snapshot — so nothing about the scanned tree remains in storage after the app closes. The disposition recovery manifests stay (data safety outranks the preference; the wizards say so while it is on). */
    ephemeralScan: boolean;
  };
  /** The notification switches. */
  notifications: {
    toasts: boolean;
    sound: boolean;
    /** The chime set. */
    soundTheme: "classic" | "gentle" | "alert";
    voice: boolean;
    voiceKind: "browser" | "female" | "male";
    voiceSpeed: "slow" | "normal" | "fast";
  };
  /** The Smart Organizer knobs (the Settings ▸ Organization tab — the technique thresholds, the sample budgets and the destination contract). */
  organization: {
    /** The Jaccard floor for the textual + MinHash techniques (0.1-0.95). */
    jaccardFloor: number;
    /** The SimHash Hamming ceiling (0-24 bits). */
    simhashBits: number;
    /** The color-histogram Bhattacharyya ceiling (0.05-0.9). */
    histogramDistance: number;
    /** The Markov Hellinger ceiling (0.05-0.9). */
    markovDistance: number;
    /** The head byte-sample budget the fingerprint lanes read (2-64 KB). */
    byteSampleKb: number;
    /** The text-sample budget in characters (256-16,384). */
    textSampleChars: number;
    /** The destination folder inside the granted root the organized trees land in. */
    destinationFolder: string;
    /** The name-conflict policy for the organized moves. */
    conflictPolicy: "suffix" | "skip" | "overwrite";
    /** The dry-run default for the organizer dialog's toggle. */
    dryRunDefault: boolean;
  };
  /** The log view knobs. */
  logs: {
    level: "debug" | "info" | "warn" | "error";
    maxEntries: number;
    autoscroll: boolean;
  };
  /** The home-lab integration group (ships DISABLED and empty — nothing posts anywhere unless the user configures it). */
  integrations: {
    /** The loopback dashboard endpoint for scan summaries (empty = never posts). */
    webhookUrl: string;
  };
}

/** The toast duration in milliseconds for each setting value. */
export function ToastDurationMs(duration: Settings["ui"]["toastDuration"]): number {
  // The duration table.
  return duration === "short" ? 2600 : duration === "long" ? 9000 : 5200;
}

/** The defaults. */
export function DefaultSettings(): Settings {
  // The canonical defaults object.
  return {
    settingsSchemaVersion: 5,
    themeId: "dupexam-light",
    themeMode: "light",
    fontId: "system",
    textScale: 100,
    density: "default",
    a11y: {
      highContrast: false,
      reduceMotion: false,
      colorBlindMode: "none",
      dyslexiaFont: false,
      largeTargets: false,
      underlineLinks: false,
      readableSpacing: false,
      alignNumbers: true,
      muteColors: false,
      focusIndicators: true,
      readingComfort: false,
    },
    ui: { menuTooltips: false, hintTooltips: true, toastDuration: "normal", clipboardCapacity: 10, confirmLogClear: true, jumpToResults: true, interfaceLocale: "en" },
    behavior: { defaultStrategy: "KeepNewest", doubleClickAction: "Expand", askBeforeLeaving: false },
    performance: { workerCount: "auto", batchSize: 2000, largeFileNativeLimit: 32 * 1024 * 1024, hashChunk: 8 * 1024 * 1024, quickHashAlgo: "sha256", fastIntermediate: false, digestCache: true, gpuHashing: "auto", overlapEnumeration: true },
    scan: { minSize: "0 B", skipHidden: true, skipZero: false, similar: false, scoreMin: 70, timeHorizonDays: 180, perceptualBias: 50, verifyBytes: true, defaultExclude: "{node_modules,.git,.dupexam-trash}", defaultIncludes: "", zipDeflate: false, dryRunDefault: false, ephemeralScan: false },
    notifications: { toasts: true, sound: false, soundTheme: "classic", voice: false, voiceKind: "browser", voiceSpeed: "normal" },
    organization: { jaccardFloor: 0.6, simhashBits: 5, histogramDistance: 0.3, markovDistance: 0.3, byteSampleKb: 8, textSampleChars: 4096, destinationFolder: "_Organized", conflictPolicy: "suffix", dryRunDefault: false },
    logs: { level: "debug", maxEntries: 5000, autoscroll: true },
    integrations: { webhookUrl: "" },
  };
}

/** Load settings from localStorage with a deep-merge over defaults. */
export function LoadSettings(): Settings {
  // The defaults baseline.
  const defaults = DefaultSettings();
  try {
    // The stored document.
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      return defaults;
    }
    const stored = JSON.parse(raw) as Partial<Settings>;
    // The deep merge (stored wins per key).
    const merged = MergeSettings(defaults, stored);
    // The theme-coherence reconcile: a palette carries its own family, so a stored dark palette under a "light" mode (or the reverse — a state the older builds could persist) is corrected to the palette's family on load; the palette wins because it is what the user last saw rendered.
    if (merged.themeMode !== "system" && merged.themeMode !== ThemeFamilyOf(merged.themeId)) {
      merged.themeMode = ThemeFamilyOf(merged.themeId);
    }
    return merged;
  } catch {
    return defaults;
  }
}

/** Deep-merge stored settings over the defaults, CLAMPING every imported value against the same bounds the UI's writers enforce (a hand-edited file with textScale 999 once rendered the whole app at ~10× — including the settings dialog that had to undo it). */
function MergeSettings(defaults: Settings, stored: Partial<Settings>): Settings {
  // The merged output.
  const merged: Settings = { ...defaults };
  (Object.keys(defaults) as (keyof Settings)[]).forEach((key) => {
    // The nested object merge (per-key: a same-typed value passes, a wrong-typed value falls back to the default, numbers clamp into the writers' bands).
    if (typeof defaults[key] === "object" && defaults[key] !== null && typeof stored[key] === "object" && stored[key] !== null) {
      const nestedDefault = defaults[key] as Record<string, unknown>;
      const nestedStored = stored[key] as Record<string, unknown>;
      const nestedOut: Record<string, unknown> = { ...nestedDefault };
      Object.keys(nestedDefault).forEach((nestedKey) => {
        const def = nestedDefault[nestedKey];
        const val = nestedStored[nestedKey];
        if (val === undefined) {
          return;
        }
        if (typeof def === "number" && typeof val === "number" && Number.isFinite(val)) {
          // The numeric clamp into the writer bands (a number outside a band is pinned into it — the ceiling AND the floor, so an imported textScale of 0 or 999 both land inside 90-130).
          nestedOut[nestedKey] = Math.max(NUMERIC_SETTING_FLOORS[nestedKey] ?? 0, Math.min(val, NUMERIC_SETTING_CEILINGS[nestedKey] ?? Number.MAX_SAFE_INTEGER));
          // The clipboard ring snaps onto the offered set (5/10/25) after the clamp — an imported 100 showed as "10" in the segmented control while the ring kept 100.
          if (nestedKey === "clipboardCapacity" && typeof nestedOut[nestedKey] === "number") {
            const raw = nestedOut[nestedKey] as number;
            nestedOut[nestedKey] = (raw === 5 || raw === 10 || raw === 25 ? raw : [5, 10, 25].reduce((best, option) => (Math.abs(option - raw) < Math.abs(best - raw) ? option : best), 10)) as 5 | 10 | 25;
          }
        } else if (typeof def === typeof val) {
          nestedOut[nestedKey] = val;
        }
        // A wrong-typed value keeps the default (never NaN into a CSS variable).
      });
      (merged[key] as Record<string, unknown>) = nestedOut as never;
    } else if (stored[key] !== undefined && typeof defaults[key] === typeof stored[key]) {
      (merged[key] as unknown) = stored[key];
    }
  });
  return merged;
}

/** The numeric settings' writer bands (the same bounds the settings dialog's NumberFields clamp on commit — the import path now enforces them too). The dead keys are gone (toastDurationMs is a string union, workerCount a string; no laneRampSeconds field exists) and every ceiling matches the dialog's own field band exactly. */
const NUMERIC_SETTING_CEILINGS: Record<string, number> = { textScale: 130, clipboardCapacity: 100, maxEntries: 20000, batchSize: 10000, largeFileNativeLimit: 1024 * 1024 * 1024, hashChunk: 64 * 1024 * 1024, scoreMin: 100, timeHorizonDays: 3650, perceptualBias: 100, jaccardFloor: 0.95, simhashBits: 24, histogramDistance: 0.9, markovDistance: 0.9, byteSampleKb: 64, textSampleChars: 16384 };

/** The numeric settings' writer-band FLOORS — the import clamp's other half. The old clamp floored every number at 0, so an imported `textScale: 0` rendered the whole app at 0 px (calc(16px * 0)) — the exact bug class the clamp's own comment claimed to have fixed, arriving from below instead of above. */
const NUMERIC_SETTING_FLOORS: Record<string, number> = { textScale: 90, clipboardCapacity: 5, maxEntries: 500, batchSize: 100, scoreMin: 0, timeHorizonDays: 1, perceptualBias: 0, jaccardFloor: 0.1, simhashBits: 0, histogramDistance: 0.05, markovDistance: 0.05, byteSampleKb: 2, textSampleChars: 256 };

/** Persist settings to localStorage. */
export function SaveSettings(settings: Settings): boolean {
  // The guarded write (the boolean surfaces quota failures — the caller toasts instead of a silent session-only fallback).
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch {
    // The storage is full or unavailable — settings stay session-only and the UI says so.
    return false;
  }
}

/** Reset settings (clear the key, return defaults). */
export function ResetSettings(): Settings {
  // The removal plus fresh defaults.
  try {
    localStorage.removeItem(SETTINGS_KEY);
  } catch {
    // Ignore the unavailable storage.
  }
  return DefaultSettings();
}

/** Export settings as text. */
export function ExportSettings(settings: Settings): string {
  // The serialized form.
  return JSON.stringify(settings, null, 2);
}

/** Import settings from text (validated against the defaults shape). */
export interface ImportOutcome {
  /** The merged settings (null on a hard parse failure). */
  Settings: Settings | null;
  /** The version note (a migration warning when the file's schema differs from the app's). */
  Warning: string;
}

/** Import a settings document (the schema version is CHECKED — an older file merges with a warning naming the gap, never silently). */
export function ImportSettingsChecked(text: string): ImportOutcome {
  // The guarded parse.
  try {
    const parsed = JSON.parse(text) as Partial<Settings> & { settingsSchemaVersion?: number };
    if (typeof parsed !== "object" || parsed === null) {
      return { Settings: null, Warning: "That file is not a valid settings document." };
    }
    const current = DefaultSettings().settingsSchemaVersion;
    const fileVersion = typeof parsed.settingsSchemaVersion === "number" ? parsed.settingsSchemaVersion : 0;
    const warning = fileVersion === current ? "" : `That file carries settings schema v${fileVersion || "unknown"} (this app ships v${current}) — unknown keys are dropped and missing ones reset to defaults.`;
    return { Settings: MergeSettings(DefaultSettings(), parsed), Warning: warning };
  } catch {
    return { Settings: null, Warning: "That file is not a valid settings document." };
  }
}

/** Import settings (the legacy boolean entry point). */
export function ImportSettings(text: string): Settings | null {
  // The checked import's settings half.
  return ImportSettingsChecked(text).Settings;
}

/** Apply the appearance/a11y attributes to the document root. */
export function ApplySettings(settings: Settings): void {
  // The html element.
  const html = document.documentElement;
  // The theme id and mode.
  html.dataset.theme = settings.themeId;
  // The dark class for Tailwind's dark variant.
  if (settings.themeMode === "dark" || (settings.themeMode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
    html.classList.add("dark");
  } else {
    html.classList.remove("dark");
  }
  // The font/density/scale attributes.
  html.dataset.font = settings.fontId;
  html.dataset.density = settings.density;
  html.style.setProperty("--text-scale", String(settings.textScale / 100));
  // The a11y attribute flags (reduced motion honors the OS preference too — the manual switch stays as an override, the media query keeps the animation-less default for visitors who never opened settings).
  html.dataset.contrast = settings.a11y.highContrast ? "high" : "normal";
  html.dataset.motion = settings.a11y.reduceMotion || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "reduced" : "normal";
  html.dataset.cvd = settings.a11y.colorBlindMode;
  html.dataset.dyslexia = settings.a11y.dyslexiaFont ? "on" : "off";
  html.dataset.targets = settings.a11y.largeTargets ? "large" : "normal";
  html.dataset.links = settings.a11y.underlineLinks ? "underline" : "normal";
  html.dataset.spacing = settings.a11y.readableSpacing ? "readable" : "normal";
  html.dataset.numbers = settings.a11y.alignNumbers ? "tabular" : "normal";
  html.dataset.mutedColors = settings.a11y.muteColors ? "on" : "off";
  html.dataset.focus = settings.a11y.focusIndicators ? "visible" : "normal";
  html.dataset.tooltips = settings.ui.menuTooltips ? "on" : "off";
  // The interface locale (the locale pack the string accessor reads — set BEFORE any chrome renders; the boot script sets it even earlier for the first paint).
  SetInterfaceLocale(settings.ui.interfaceLocale ?? "en");
  html.dataset.hints = settings.ui.hintTooltips ? "on" : "off";
  document.body?.classList.toggle("reading-comfort", settings.a11y.readingComfort);
  // The logger capacity follows the setting.
  const maxEntries = settings.logs.maxEntries;
  if (maxEntries >= 500 && maxEntries <= 20000) {
    Logger.SetMaxEntries(maxEntries);
  }
}
