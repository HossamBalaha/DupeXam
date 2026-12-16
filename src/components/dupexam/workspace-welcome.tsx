"use client";

/** The workspace welcome card (the IDE's mechanism, DupeXam edition): shown in the Results tab while no scan has run — the real-folder entry point, the tour/wizard offers and the hints grid. No synthetic entry points exist. */
import * as React from "react";
import { Button } from "@/components/ui/button";
import { useIde, IsScanning } from "@/components/dupexam/ide-state";
import { APP_VERSION, WIZARD_DONE_KEY, PublicAsset } from "@/lib/dupexam/config";
import { PickFolder } from "@/lib/dupexam/fs-compat";

/** The real shortcut hints (the palette owns Ctrl+K). */
const HINTS: { keys: string; label: string }[] = [
  { keys: "Ctrl+K", label: "Command palette" },
  { keys: "Ctrl+1/2", label: "Scan / Results tab" },
  { keys: "Ctrl+B", label: "Toggle the sources sidebar" },
  { keys: "Ctrl+J", label: "Toggle the output panel" },
  { keys: "Alt+G", label: "Grouped / flat results" },
  { keys: "Ctrl+,", label: "Open settings" },
  { keys: "?", label: "Keyboard shortcuts" },
];

/** The exported welcome card. */
export function WorkspaceWelcome() {
  // The state + actions.
  const ide = useIde();
  // The first-run flag (the wizard has never been finished or skipped): the wizard is BUTTON-ONLY, so the card draws a gentle highlight on its button the first time around — a pulse the reader can follow, not a modal they must dismiss.
  const [firstRun, setFirstRun] = React.useState(false);
  React.useEffect(() => {
    try {
      setFirstRun(!localStorage.getItem(WIZARD_DONE_KEY));
    } catch {
      setFirstRun(false);
    }
  }, []);
  // The root picker (provider-aware: FS-API on Chromium, directory input elsewhere) — the whole pick → stage span carries the loading state (the welcome card's button disables and the spinner row shows in the Sources sidebar until the root lands).
  const pickRoot = async () => {
    // The mid-session refusal (the welcome picker carries the same contract every other grant path carries — wait for the running session or cancel it first).
    if (IsScanning(ide.scan)) {
      ide.Toast("A scan session is running — wait until it completes or cancel the current session before granting a new folder.", "warning", "Session in progress");
      return;
    }
    // The loading window open (the same 300ms-minimum contract the sidebar picker carries).
    const startedAt = Date.now();
    ide.SetRootLoading("Waiting for the folder picker — the files stage once the folder is chosen…");
    try {
      // The guarded folder pick (null on cancel).
      const grant = await PickFolder();
      if (grant) {
        // The staging label (the real name once it is known).
        ide.SetRootLoading(`Loading “${grant.Name}”…`);
        // The duplicate-name guard (every other grant path enforces it — a second grant of the same folder double-reports its duplicates).
        if (ide.roots.some((root) => root.Name === grant.Name)) {
          ide.Toast(`A root named “${grant.Name}” is already granted — the same folder scanned twice reports every duplicate twice. Grant a different folder, or remove the old root first.`, "warning", "Duplicate root");
          return;
        }
        ide.AddRoot(grant);
        ide.Toast(`Root “${grant.Name}” granted. Press Scan when ready.`, "success", "Root added");
      }
    } finally {
      // The 300ms skeleton minimum (the flash-free contract).
      const remaining = 300 - (Date.now() - startedAt);
      if (remaining > 0) {
        await new Promise((resolve) => setTimeout(resolve, remaining));
      }
      ide.SetRootLoading(null);
    }
  };
  return (
    <div className="dupexam-scroll flex h-full items-center justify-center p-6" data-tutorial="welcome">
      <div className="w-full max-w-2xl">
        {/* The brand block. */}
        <div className="flex items-center gap-3">
          <img src={PublicAsset("/logo.svg")} alt="" aria-hidden="true" className="h-12 w-12" />
          <div>
            <h2 className="text-lg font-semibold">
              Welcome to Dupe<span className="text-[var(--primary)]">Xam</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)]">Version {APP_VERSION} · the local-first duplicate file workbench · everything stays on this machine</p>
          </div>
        </div>
        {/* The entry-point grid (one real action; no synthetic paths). */}
        <div className="mt-6 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button type="button" onClick={() => void pickRoot()} disabled={!ide.canGrantFolders || ide.rootLoading !== null} className="rounded border bg-[var(--surface)] p-4 text-left hover:border-[var(--primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50" title={ide.rootLoading !== null ? "A folder is still loading — the pick unlocks when it lands" : ide.canGrantFolders ? "Grant a real folder" : "This browser cannot grant folders"}>
            <span className="block text-lg">📁</span>
            <span className="mt-1 block text-sm font-medium">Scan a real folder</span>
            <span className="mt-0.5 block text-xs text-[var(--text-muted)]">{ide.hasFsAccess ? "Grant through the File System Access API, then press Scan" : "Grant through the browser's folder picker (directory input), then press Scan"}</span>
          </button>
          <button type="button" onClick={() => ide.SetTab("scan")} className="rounded border bg-[var(--surface)] p-4 text-left hover:border-[var(--primary)] hover:bg-[var(--surface-hover)]">
            <span className="block text-lg">🧭</span>
            <span className="mt-1 block text-sm font-medium">Open the scan setup</span>
            <span className="mt-0.5 block text-xs text-[var(--text-muted)]">Review the criteria and the roots in the Sources sidebar</span>
          </button>
        </div>
        {/* The guided-tour + wizard row. */}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => ide.StartTour()}>
            Show the guided tour
          </Button>
          <Button variant="outline" size="sm" onClick={() => ide.OpenAppWizard()} className={firstRun ? "dupexam-tour-pulse border-[var(--primary)] font-medium" : undefined} title={firstRun ? "First run — the five-step setup wizard tunes the default criteria, the theme and the working mode" : "The five-step setup wizard: the real-scan contract, the default criteria and the theme"}>
            Run the app wizard{firstRun ? " · start here" : ""}
          </Button>
          <Button variant="outline" size="sm" onClick={() => ide.OpenAux("strategies")}>
            Browse the strategies
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.open("https://dupexam.readthedocs.io/", "_blank", "noopener,noreferrer")}>
            Read the documentation
          </Button>
          {ide.checkpoint && (
            <Button size="sm" onClick={() => void ide.ResumeCheckpoint()} title={`The saved enumeration holds ${ide.checkpoint.FileCount.toLocaleString()} files from ${ide.checkpoint.RootNames.join(", ")} — resume it without re-walking the tree`}>
              Resume the saved scan ({ide.checkpoint.FileCount.toLocaleString()} files)
            </Button>
          )}
        </div>
        {/* The hints grid. */}
        <div className="mt-6 grid grid-cols-1 gap-x-6 gap-y-1 rounded border bg-[var(--surface)] p-3 sm:grid-cols-2">
          {HINTS.map((hint) => (
            <div key={hint.keys} className="flex items-center justify-between py-1 text-xs">
              <span className="text-[var(--text-muted)]">{hint.label}</span>
              <kbd className="rounded border bg-[var(--surface-hover)] px-2 py-0.5 font-mono text-[10px]">{hint.keys}</kbd>
            </div>
 ))}
        </div>
      </div>
    </div>
 );
}
