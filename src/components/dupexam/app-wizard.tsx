"use client";

/** The app wizard — the five-step guided setup (the real-scan contract, the default criteria, the theme, then the safety reminders on the workbench). BUTTON-ONLY by design: it opens from File ▸ Run the app wizard, Help ▸ Getting started ▸ Run the app wizard, the welcome card's highlighted button on a first run, or the command palette — never automatically at app start. The guided tour is the first-run onboarding surface instead (it starts once by itself on the very first launch); the wizard's finish step still offers the explicit one-click chain into the tour. */
import * as React from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useIde } from "@/components/dupexam/ide-state";
import { APP_VERSION, WIZARD_DONE_KEY } from "@/lib/dupexam/config";
import { THEMES } from "@/lib/dupexam/themes";

/** The wizard step ids. */
const STEPS = ["welcome", "mode", "criteria", "theme", "finish"] as const;

/** The exported wizard dialog. */
export function AppWizard({ onFinish }: { onFinish(startTour: boolean): void }) {
  // The state + actions.
  const ide = useIde();
  // The active step.
  const [step, setStep] = React.useState<(typeof STEPS)[number]>("welcome");
  // The wizard-local criteria drafts (mirrored LIVE into the criteria store per change — the sidebar and the wizard never disagree mid-run; the mount pass is skipped below).
  const [minSize, setMinSize] = React.useState(ide.criteria.MinSize);
  const [skipHidden, setSkipHidden] = React.useState(ide.criteria.SkipHidden);
  const [similar, setSimilar] = React.useState(ide.criteria.Similar);
  const [verify, setVerify] = React.useState(ide.criteria.VerifyBytes);
  // The wizard steps index.
  const stepIndex = STEPS.indexOf(step);
  // The next/finish navigation.
  const advance = () => {
    if (stepIndex < STEPS.length - 1) {
      // Leaving the criteria step commits its staged drafts (the mirror writes through at step boundaries, never per keystroke).
      stageCriteria();
      commitCriteria();
      setStep(STEPS[stepIndex + 1]);
    }
  };
  // The live criteria mirror (the sidebar reads the criteria store — the wizard's drafts write through as they change so the two surfaces never disagree mid-wizard). The MOUNT pass is skipped: the drafts initialize FROM the current criteria, so the first write was an identical-valued no-op that still tripped the filter-only-diff flag (a bogus "Re-run changed filters" button) and could toast "criteria locked" when the wizard opened mid-scan.
  // The deferred mirror: the criteria drafts write through ONLY when the step advances or the wizard finishes — a per-keystroke mirror armed "Re-run changed filters" for a half-typed draft the user had not committed, and a stray click on that sidebar affordance regrouped the results against it.
  const pendingCriteria = React.useRef<{ MinSize: string; SkipHidden: boolean; Similar: boolean; VerifyBytes: boolean } | null>(null);
  const stageCriteria = () => {
    pendingCriteria.current = { MinSize: minSize, SkipHidden: skipHidden, Similar: similar, VerifyBytes: verify };
  };
  const commitCriteria = () => {
    const staged = pendingCriteria.current;
    pendingCriteria.current = null;
    if (staged) {
      // The drafts-differ gate: the staged quartet commits ONLY when it truly differs from the live criteria — the unmount commit used to re-submit unchanged drafts verbatim, and a wizard closed mid-scan answered with a spurious "criteria locked" toast (the guard fires on ANY UpdateCriteria call, not only a real change).
      const live = ide.criteria;
      const unchanged = staged.MinSize === live.MinSize && staged.SkipHidden === live.SkipHidden && staged.Similar === live.Similar && staged.VerifyBytes === live.VerifyBytes;
      if (!unchanged) {
        ide.UpdateCriteria(staged);
      }
    }
  };
  // The staging sweep (every draft change re-stages the current quartet — the write-through stays deferred to the step boundary).
  React.useEffect(() => {
    stageCriteria();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the staging tracks the drafts only.
  }, [minSize, skipHidden, similar, verify]);
  React.useEffect(() => {
    // The unmount commit (closing the wizard any other way — the X, Escape, a browser reload — still writes the drafts the user left standing; a closed wizard's typed size silently vanishing was the alternative).
    return () => {
      commitCriteria();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the commit reads the staged ref; the actions object is stable per render.
  }, []);

  // The finish path: mark the wizard done, then hand the chain choice to the shell (the criteria mirror already wrote every draft through — no second apply). The startTour flag rides the button the reader picked on the finish step; the default footer button lands on the workbench alone.
  const finish = (startTour = false) => {
    commitCriteria();
    try {
      localStorage.setItem(WIZARD_DONE_KEY, String(Date.now()));
    } catch {
      // The storage write failure keeps the wizard offerable next boot.
    }
    onFinish(startTour);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && finish()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            DupeXam {APP_VERSION} — the app wizard
            <span className="ml-auto text-xs font-normal text-[var(--text-muted)]">
              Step {stepIndex + 1} of {STEPS.length}
            </span>
          </DialogTitle>
          <DialogDescription>Set the workbench up in five steps; every choice is changeable later in Settings.</DialogDescription>
        </DialogHeader>
        {/* The step bodies. */}
        {step === "welcome" && (
          <div className="space-y-3 text-sm">
            <p className="text-[var(--text-muted)]">DupeXam finds duplicate files with a five-stage checksum pipeline, marks one keeper per group with a selection strategy, and moves, trashes, or deletes the copies with a recovery manifest and a full audit log. Everything runs on this machine — no uploads, no network calls.</p>
            <div className="rounded border bg-[var(--surface-hover)] p-3 text-xs">
              <div className="font-medium">What the IDE gives you</div>
              <ul className="mt-1 list-inside list-disc space-y-0.5 text-[var(--text-muted)]">
                <li>A resizable Sources sidebar (roots, criteria, the run controls) beside the Scan / Results workspace tabs.</li>
                <li>The command palette (Ctrl+K) reaching every command, strategy, and theme.</li>
                <li>A status bar that tracks the scan phase, the reclaimable bytes, and the selection live.</li>
              </ul>
            </div>
          </div>
 )}
        {step === "mode" && (
          <div className="space-y-2 text-sm">
            <p className="text-[var(--text-muted)]">DupeXam scans real folders only — there is no synthetic data path. Grant a directory and every byte is read from your disk on this machine.</p>
            {/* The real-grant explainer card (provider-aware: the FS API when present, the directory input otherwise). */}
            <div className={`flex w-full items-start gap-3 rounded border p-3 ${ide.canGrantFolders ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_8%,transparent)]" : "border-[var(--warning)] bg-[color-mix(in_srgb,var(--warning)_8%,transparent)]"}`}>
              <span className="text-lg">📁</span>
              <span>
                <span className="block font-medium">Real folders{ide.canGrantFolders ? "" : " — this browser cannot grant them"}</span>
                <span className="mt-0.5 block text-xs text-[var(--text-muted)]">{ide.hasFsAccess ? "Grant directories through the File System Access API (Chrome, Edge, or Opera on desktop) and scan the actual bytes." : ide.canGrantFolders ? "This browser (Firefox/Safari) grants folders through the directory input — scans and hashing work unchanged; Move/Trash/Delete export copies + manifests instead of modifying the source folder." : "No folder-grant path exists in this browser."}</span>
              </span>
            </div>
          </div>
 )}
        {step === "criteria" && (
          <div className="space-y-1 text-sm">
            <p className="mb-2 text-[var(--text-muted)]">The default scan criteria — the Scan view exposes the same fields for every run.</p>
            <label className="flex items-center gap-3 py-1.5">
              <span className="w-44 text-[var(--text-muted)]">Minimum size</span>
              <Input value={minSize} onChange={(event) => setMinSize(event.target.value)} className="h-8 w-32" aria-label="Minimum size" />
            </label>
            <label className="flex items-center gap-3 py-1.5">
              <span className="w-44 text-[var(--text-muted)]">Skip hidden files</span>
              <Switch checked={skipHidden} onCheckedChange={setSkipHidden} />
            </label>
            <label className="flex items-center gap-3 py-1.5">
              <span className="w-44 text-[var(--text-muted)]">Similar matching</span>
              <Switch checked={similar} onCheckedChange={setSimilar} />
            </label>
            <label className="flex items-center gap-3 py-1.5">
              <span className="w-44 text-[var(--text-muted)]">Byte verification</span>
              <Switch checked={verify} onCheckedChange={setVerify} />
            </label>
          </div>
 )}
        {step === "theme" && (
          <div className="space-y-2 text-sm">
            <p className="text-[var(--text-muted)]">Pick a starting appearance — {THEMES.length} themes ship, light and dark; the mode can follow the system.</p>
            <div className="grid grid-cols-2 gap-2">
              {/* The curated four (aria-pressed carries the selection state — the old border-only styling was invisible to screen readers). */}
              {THEMES.slice(0, 4).map((theme) => (
                <button key={theme.Id} type="button" aria-pressed={ide.settings.themeId === theme.Id} onClick={() => ide.UpdateSettings({ themeId: theme.Id })} className={`rounded border p-2 text-left text-xs ${ide.settings.themeId === theme.Id ? "border-[var(--primary)]" : "hover:bg-[var(--surface-hover)]"}`}>
                  <span className="mr-1.5 inline-block h-3 w-3 rounded-sm border align-middle" style={{ background: theme.Primary, borderColor: theme.Border }} />
                  <span className="align-middle font-medium">{theme.Label}</span>
                  <span className="mt-0.5 block text-[var(--text-muted)]">{theme.Dark ? "dark base" : "light base"}</span>
                </button>
 ))}
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">The curated four above — the full {THEMES.length.toLocaleString()} live in Settings ▸ Appearance (the swatch grid), the theme dropdown and the command palette.</p>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[var(--text-muted)]">Mode:</span>
              {(["light", "dark", "system"] as const).map((mode) => (
                <button key={mode} type="button" aria-pressed={ide.settings.themeMode === mode} onClick={() => ide.UpdateSettings({ themeMode: mode })} className={`rounded border px-2.5 py-1 capitalize ${ide.settings.themeMode === mode ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] font-medium" : "hover:bg-[var(--surface-hover)]"}`}>
                  {mode}
                </button>
 ))}
            </div>
            <label className="flex items-center gap-3 pt-1 text-xs">
              <Switch checked={ide.settings.themeMode === "system"} onCheckedChange={(checked) => ide.UpdateSettings({ themeMode: checked ? "system" : document.documentElement.classList.contains("dark") ? "dark" : "light" })} />
              Follow the system mode instead
            </label>
          </div>
 )}
        {step === "finish" && (
          <div className="space-y-3 text-sm">
            <p className="text-[var(--text-muted)]">Ready. The workbench starts on the Scan tab with a folder grant waiting. The guided tour spotlights each surface in eight steps — take it now or any time later (it also starts by itself once on the very first launch; Help ▸ Guided tour, Tools ▸ Show the guided tour, the command palette, or the ?tour=1 link re-open it); it remembers where you leave off.</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => finish(true)} className="rounded border-2 border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] p-3 text-left transition-colors hover:bg-[color-mix(in_srgb,var(--primary)_16%,transparent)]">
                <span className="block text-sm font-semibold">Take the guided tour</span>
                <span className="mt-0.5 block text-xs text-[var(--text-muted)]">Eight spotlighted steps — the menu bar, the sidebar, the criteria, the run controls, the workspace, the output panel, the status footer and the shortcuts.</span>
              </button>
              <button type="button" onClick={() => finish(false)} className="rounded border p-3 text-left transition-colors hover:bg-[var(--surface-hover)]">
                <span className="block text-sm font-semibold">Open the workbench</span>
                <span className="mt-0.5 block text-xs text-[var(--text-muted)]">Straight to the Scan tab — the tour stays one click away on the welcome card.</span>
              </button>
            </div>
            <div className="rounded border bg-[var(--surface-hover)] p-3 text-xs text-[var(--text-muted)]">
              <div className="font-medium text-[var(--text)]">Safety reminders</div>
              <ul className="mt-1 list-inside list-disc space-y-0.5">
                <li>Move is the recoverable disposition — every move writes an OP-…recovery manifest.</li>
                <li>Trash and delete are not recoverable; delete asks for a typed confirmation.</li>
                <li>The log and the operation history record every action with counts and destinations.</li>
              </ul>
            </div>
          </div>
        )}
        {/* The wizard footer navigation. */}
        <DialogFooter>
          {stepIndex > 0 && (
            <Button variant="outline" onClick={() => setStep(STEPS[stepIndex - 1])}>
              Back
            </Button>
 )}
          {stepIndex < STEPS.length - 1 ? (
            <Button className="ml-auto" onClick={advance}>
              Continue
            </Button>
          ) : (
            <Button className="ml-auto" onClick={() => finish(false)}>
              Finish & open the workbench
            </Button>
          )}
        </DialogFooter>
        {/* The progress dots. */}
        <div className="flex items-center justify-center gap-1.5" aria-hidden>
          {STEPS.map((id, i) => (
            <span key={id} className={`h-1.5 w-1.5 rounded-full ${i === stepIndex ? "bg-[var(--primary)]" : "bg-[var(--border)]"}`} />
 ))}
        </div>
      </DialogContent>
    </Dialog>
 );
}
