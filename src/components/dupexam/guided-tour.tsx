"use client";

/** The guided tour — the IDE contract: eight steps, each carrying the selector of the surface it describes, so the tour SPOTLIGHTS it (a dimming cutout ring that tracks the target through resizes, scrolls and lazy mounts, with a numbered step badge pinned to the ring) instead of describing a place the reader must find. The tour runs ONCE automatically on the FIRST launch (the shell's first-run effect owns that gate — the seen flag is written the moment the tour opens, so a skipped tour never re-offers itself) and stays re-openable any time (Help ▸ Guided tour, Tools ▸ Show the guided tour, the welcome card, the command palette, the ?tour=1 link), remembering the furthest step — a re-open offers to resume where the reader left off instead of always restarting at step one. The counts in the copy come from the live registries (the themes table and the strategy table), so the text can never drift from the code again. */
import * as React from "react";
import { Button } from "@/components/ui/button";
import { useIde } from "@/components/dupexam/ide-state";
import { TOUR_PROGRESS_KEY, TOUR_SEEN_KEY } from "@/lib/dupexam/config";
import { THEMES } from "@/lib/dupexam/themes";
import { STRATEGIES } from "@/lib/dupexam/selector";

/** One tour step: the target selector, the card placement, and an optional surface ENSURE (a step about the sidebar or the output panel OPENS that surface first — the old spotlight silently no-oped when the target was unmounted: a returning user with a closed panel got plain text with no ring and no scroll). */
interface TourStep {
  title: string;
  body: string;
  target: string;
  placement: "below" | "above" | "right" | "center";
  ensure?: "sidebar" | "bottom";
}

/** The tour steps (the teaching order: navigate, grant, tune, run, read, inspect, measure, then the shortcuts wrap-up). The counts interpolate the live registries — the themes and the strategies tables are the single source of truth, so a registry change updates the copy with it. */
const TOUR_STEPS: TourStep[] = [
  {
    title: "The menu bar",
    body: `File grants roots and runs scans, Selection holds the ${STRATEGIES.length} keeper strategies, View switches tabs, panels and the ${THEMES.length} themes, Organize opens the Smart Organizer (fourteen deterministic clustering techniques over a granted folder, with the manifest-first undo), Window resets the layout, Help reaches the app wizard, this tour, the docs and the repository. Every trigger carries a tooltip.`,
    target: "[data-tutorial='menubar']",
    placement: "below",
  },
  {
    title: "The sources sidebar",
    body: "The resizable Sources column: folder roots granted through the File System Access API or the browser's directory input (Firefox works), the scan criteria, and the run controls. Drag its gutter to resize — the width is remembered. Ctrl+B hides it.",
    target: "[data-tutorial='sidebar']",
    placement: "right",
    ensure: "sidebar",
  },
  {
    title: "The scan criteria",
    body: "Every knob that decides what gets scanned: the size band, the extension allow-list, the exclude and include globs, the hidden/zero skips, similar matching with its score floor, and the byte-verification toggle. Every field carries a “?” help card; invalid bounds surface inline before the run.",
    target: "[data-tutorial='criteria']",
    placement: "right",
    ensure: "sidebar",
  },
  {
    title: "The run controls",
    body: "Scan (or Ctrl+Enter) starts the staged pipeline — enumeration and size grouping, the sampled quick checksums, the confirming full SHA-256, exact grouping, optional byte verification, optional similar matching. Pause and Cancel sit beside it while a scan works, and a filter-only change offers the instant Re-run without re-reading a byte.",
    target: "[data-tutorial='run-controls']",
    placement: "right",
    ensure: "sidebar",
  },
  {
    title: "The workspace",
    body: "The Scan tab (guidance and the live progress card) and the Results tab — five view modes: the virtualized table, the group cards, the thumbnail gallery, the biggest-wins list and the beginner overview, all over one filter pipeline with the tick (keep) / cross (will-move) marks. The former Strategies, Recovery, Operations and Log views live as modals under Tools.",
    target: "[data-tutorial='workspace']",
    placement: "below",
  },
  {
    title: "The output panel",
    body: "The Log and Operations tabs tail the run live; drag the gutter above it to resize (the height is remembered). Ctrl+J toggles the whole panel.",
    target: "[data-tutorial='bottom']",
    placement: "above",
    ensure: "bottom",
  },
  {
    title: "The status footer",
    body: "The live workspace state: the scan phase, the file and group counts, the reclaimable bytes, the selection size, the scan rate, the worker count, and the folder-grant provider (FS API or directory input). Every chip is clickable.",
    target: "[data-tutorial='status']",
    placement: "above",
  },
  {
    title: "You're all set",
    body: `Press Ctrl+K for the command palette, Ctrl+, for Settings, Ctrl+1 / Ctrl+2 to switch tabs, Ctrl+B for the sidebar and Ctrl+J for the output panel. This tour re-opens any time from Help ▸ Guided tour — and the five-step app wizard (the real-scan contract, the default criteria, the theme) runs from Help ▸ Run the app wizard or the welcome card.`,
    target: "",
    placement: "center",
  },
];

/** The persisted progress shape (the resume memory). */
interface TourProgress {
  furthest: number;
  completed: boolean;
}

/** Read the persisted progress (null when none exists or storage refuses). */
function ReadTourProgress(): TourProgress | null {
  try {
    const raw = localStorage.getItem(TOUR_PROGRESS_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<TourProgress>;
    const furthest = Number(parsed.furthest);
    if (!Number.isInteger(furthest) || furthest < 0 || furthest >= TOUR_STEPS.length) {
      return null;
    }
    return { furthest, completed: parsed.completed === true };
  } catch {
    return null;
  }
}

/** Persist the progress (a refusal keeps the tour working — resume memory is a convenience, never a gate). */
function WriteTourProgress(progress: TourProgress): void {
  try {
    localStorage.setItem(TOUR_PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Storage unavailable — the tour runs without the resume memory.
  }
}

/** The target tracker: resolves the step's element, measures its rect, and FOLLOWS it (resize, scroll and the MutationObserver for lazily-mounted surfaces — the rect re-reads on each). A zero-area element reads as absent so the card falls back to the centered placement. Only CHANGED geometry re-renders (the live progress ticks mutate the scan card constantly; an identity-new rect per mutation would re-render the tour at 10 Hz for nothing). */
function useTargetRect(selector: string): DOMRect | null {
  // The tracked rect.
  const [rect, setRect] = React.useState<DOMRect | null>(null);
  React.useEffect(() => {
    // The centered steps carry no selector at all.
    if (!selector) {
      setRect(null);
      return;
    }
    // The measurement pass (querySelector + getBoundingClientRect; a zero-area result reads as absent).
    const measure = () => {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element) {
        setRect((prev) => (prev === null ? prev : null));
        return;
      }
      const bounds = element.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) {
        setRect((prev) => (prev === null ? prev : null));
        return;
      }
      setRect((prev) => (prev !== null && prev.top === bounds.top && prev.left === bounds.left && prev.width === bounds.width && prev.height === bounds.height ? prev : bounds));
    };
    measure();
    // The follow wiring: resize, scroll (capture — the IDE panels scroll in nested containers), and the body mutation observer (a lazily-mounted target appears mid-tour).
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    const observer = new MutationObserver(measure);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
      observer.disconnect();
    };
  }, [selector]);
  return rect;
}

/** The exported tour card (the shell owns the open state). */
export function GuidedTour({ onClose }: { onClose(): void }) {
  // The state + actions (the ensure steps open their surface through the real actions).
  const ide = useIde();
  // The saved progress read ONCE at mount (the resume offer + the seen flag's bookkeeping base; undefined marks not-yet-read, null marks no saved progress).
  const savedProgress = React.useRef<TourProgress | null | undefined>(undefined);
  if (savedProgress.current === undefined) {
    savedProgress.current = ReadTourProgress();
  }
  // The active step.
  const [step, setStep] = React.useState(0);
  // The furthest step reached this run (persisted as it advances — the resume memory).
  const [furthest, setFurthest] = React.useState(0);
  // The resume-chip dismissal (the offer shows once per open).
  const [resumeDismissed, setResumeDismissed] = React.useState(false);
  // The previously-focused element (restored when the tour closes — the dialog semantics the card declares).
  const restoreFocus = React.useRef<HTMLElement | null>(null);
  // The primary button ref (focus moves INTO the card on open and on every step change — keyboard users reach Next without tabbing through the whole workbench).
  const primaryRef = React.useRef<HTMLButtonElement>(null);
  // The tour card root ref (the keyboard guard exempts the card's own subtree — see onKey).
  const rootRef = React.useRef<HTMLDivElement>(null);
  // The seen flag write + the focus capture (the one-time side effects of opening the tour).
  React.useEffect(() => {
    try {
      localStorage.setItem(TOUR_SEEN_KEY, "1");
    } catch {
      // Storage unavailable — the tour still runs; the first-run gating just cannot know it happened.
    }
    restoreFocus.current = document.activeElement as HTMLElement | null;
    primaryRef.current?.focus();
    return () => {
      restoreFocus.current?.focus?.();
    };
  }, []);
  React.useEffect(() => {
    primaryRef.current?.focus();
  }, [step]);
  // The keyboard step navigation (ArrowRight/ArrowLeft walk the steps, Escape closes — the same affordances the card's buttons carry).
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // The focus guard (typing arrows in a field, or arrowing through a Radix menubar/menu/
      // listbox — focus sitting on a menuitem IS that surface's own navigation — must never
      // advance the tour steps or yank the spotlight).
      const target = event.target as HTMLElement | null;
      // The tour's OWN card is exempt (the card IS a role="dialog" and the card takes focus on
      // every step — an unexempted guard would trip on the tour's own focus and kill the very
      // arrows the card's footer hint advertises).
      const inTourCard = Boolean(rootRef.current && target && rootRef.current.contains(target));
      const inTextEntry = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable === true;
      const inRadixSurface = Boolean(target?.closest('[role="menu"], [role="menubar"], [role="listbox"], [role="option"], [role="menuitem"], [role="dialog"], [role="grid"]'));
      if (!inTourCard && (inTextEntry || inRadixSurface)) {
        return;
      }
      if (event.key === "ArrowRight") {
        setStep((prev) => Math.min(TOUR_STEPS.length - 1, prev + 1));
      } else if (event.key === "ArrowLeft") {
        setStep((prev) => Math.max(0, prev - 1));
      } else if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // The current step record.
  const current = TOUR_STEPS[step];
  // The surface ensure (a step about the sidebar/output panel opens that surface BEFORE the spotlight resolves it).
  React.useEffect(() => {
    if (current?.ensure === "sidebar" && !ide.sidebarOpen) {
      ide.ToggleSidebar();
    }
    if (current?.ensure === "bottom" && !ide.bottomOpen) {
      ide.ToggleBottom();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the per-step ensure runs once per step change; the actions are stable.
  }, [step]);
  // The scroll-to-target (once per step — the tracker keeps the ring positioned afterwards).
  React.useEffect(() => {
    if (!current?.target) {
      return;
    }
    const element = document.querySelector<HTMLElement>(current.target);
    element?.scrollIntoView({ behavior: document.documentElement.dataset.motion === "reduced" ? "auto" : "smooth", block: "nearest", inline: "nearest" });
  }, [current?.target]);
  // The live target rect (the spotlight box follows the target).
  const rect = useTargetRect(current?.target ?? "");
  // The progress persistence (the furthest step this run; the completed flag lands on Done).
  React.useEffect(() => {
    if (step > furthest) {
      setFurthest(step);
      WriteTourProgress({ furthest: step, completed: false });
    }
  }, [step, furthest]);
  // The resume offer (a returning reader with unfinished progress resumes at the furthest step; a completed tour restarts clean at step one).
  const saved = savedProgress.current ?? null;
  const resumeAt = saved && saved.furthest > 0 && !saved.completed ? saved.furthest : null;
  // The finish path (the completed flag persists; the shell owns the close).
  const finish = () => {
    WriteTourProgress({ furthest: Math.max(furthest, TOUR_STEPS.length - 1), completed: true });
    onClose();
  };
  // The card position (derived from the placement + the live rect; a missing rect centers the card — the narrow-viewport bottom sheet covers everything else).
  const cardStyle = React.useMemo<React.CSSProperties>(() => {
    // The geometry constants.
    const gap = 16;
    const cardWidth = 340;
    const cardHeight = 250;
    // The narrow viewport (a phone-width window): the card docks as a bottom sheet regardless of placement — a 340px card beside a 375px screen would cover the target it describes.
    if (window.innerWidth < 640) {
      return { left: 12, right: 12, bottom: 12, width: "auto" };
    }
    // The centered placement (the wrap-up step, or a target that is absent).
    if (!rect) {
      return { left: "50%", top: "50%", transform: "translate(-50%, -50%)" };
    }
    // The per-placement geometry (each clamped inside the viewport so the card never covers its own target or leaves the screen).
    if (current?.placement === "right") {
      return { left: Math.min(rect.right + gap, window.innerWidth - cardWidth - 12), top: Math.max(12, Math.min(rect.top, window.innerHeight - cardHeight - 12)), width: cardWidth };
    }
    if (current?.placement === "above") {
      return { left: Math.max(12, Math.min(rect.left, window.innerWidth - cardWidth - 12)), top: Math.max(12, rect.top - cardHeight - gap), width: cardWidth };
    }
    // The below placement (and the centered-target fallback).
    return { left: Math.max(12, Math.min(rect.left, window.innerWidth - cardWidth - 12)), top: Math.min(rect.bottom + gap, window.innerHeight - cardHeight - 12), width: cardWidth };
  }, [rect, current?.placement]);
  return (
    <div ref={rootRef} className="fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="Guided tour">
      {/* The click-catcher backdrop (a click skips the tour — the same affordance as the card's Skip button). TRANSPARENT by design: the spotlight's 9999px box-shadow below does ALL the dimming, so the target inside the ring stays fully visible (the old 50%-black backdrop sat under the shadow and kept the spotlighted surface itself half-dimmed — the cutout the docblock promises). */}
      <div className="absolute inset-0" onClick={onClose} />
      {/* THE SPOTLIGHT CUTOUT: the box positioned exactly over the target's rect — the huge box-shadow re-dims everything except the target (the ring follows the live rect through resizes and lazy mounts), and the numbered badge at the ring's top-left corner ties the spotlight to the card's step counter. */}
      {rect && (
        <>
          <div className="pointer-events-none absolute rounded-md outline outline-2 outline-offset-2 outline-[var(--primary)] dupexam-tour-spot" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height, boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.5)" }} />
          {/* The numbered step badge (pinned to the spotlight's corner — the reader sees WHICH surface the card is describing). */}
          <div className="pointer-events-none absolute flex size-6 items-center justify-center rounded-full border-2 border-[var(--surface)] bg-[var(--primary)] text-[11px] font-bold text-[var(--primary-foreground)] shadow" style={{ left: rect.left - 12, top: Math.max(4, rect.top - 12) }} aria-hidden>
            {step + 1}
          </div>
        </>
      )}
      {/* The tour card (positioned per placement; the pop animation rides the dupexam-tour-card class). The onKeyDown Tab trap keeps focus inside the card — the dialog is aria-modal, so focus escaping behind the overlay to the dimmed (and blocked) workbench broke the modal contract. */}
      <div className="dupexam-tour-card absolute rounded-lg border-2 border-[var(--primary)] bg-[var(--surface)] p-3 shadow-2xl" style={cardStyle} onKeyDown={(event) => { if (event.key === "Tab") { event.preventDefault(); const focusables = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled])")); if (focusables.length > 0) { const currentIdx = focusables.indexOf(document.activeElement as HTMLElement); focusables[(event.shiftKey ? (currentIdx <= 0 ? focusables.length - 1 : currentIdx - 1) : (currentIdx + 1) % focusables.length)]?.focus(); } } }}>
        <div className="flex items-center gap-2 text-xs font-semibold">
          Guided tour
          <span className="text-[10px] font-normal text-[var(--text-muted)]">Step {step + 1} of {TOUR_STEPS.length} · {Math.round(((step + 1) / TOUR_STEPS.length) * 100)}%</span>
          <button type="button" className="ml-auto rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]" aria-label="Close the guided tour" onClick={onClose}>
            <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="mt-2 text-sm font-semibold">{current.title}</div>
        <div className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">{current.body}</div>
        <div className="mt-2 flex items-center gap-2">
          {step > 0 && (
            <Button variant="outline" size="sm" onClick={() => setStep(step - 1)}>
              Back
            </Button>
          )}
          {step < TOUR_STEPS.length - 1 ? (
            <Button ref={primaryRef} size="sm" className="ml-auto" onClick={() => setStep(step + 1)}>
              Next
            </Button>
          ) : (
            <Button ref={primaryRef} size="sm" className="ml-auto" onClick={finish}>
              Done
            </Button>
          )}
          {step < TOUR_STEPS.length - 1 && (
            <Button variant="ghost" size="sm" className="underline" onClick={onClose}>
              Skip
            </Button>
          )}
        </div>
        {/* The keyboard hint (the same affordances the buttons carry — arrows walk, Escape closes). */}
        <div className="mt-1.5 text-center text-[10px] text-[var(--text-muted)]" aria-hidden>
          <kbd className="rounded border bg-[var(--surface-hover)] px-1 font-mono">←</kbd> / <kbd className="rounded border bg-[var(--surface-hover)] px-1 font-mono">→</kbd> walk the steps · <kbd className="rounded border bg-[var(--surface-hover)] px-1 font-mono">Esc</kbd> closes
        </div>
        {/* The resume offer (a returning reader continues where they left off — offered once, never forced). */}
        {resumeAt !== null && !resumeDismissed && step === 0 && (
          <button type="button" className="mt-2 w-full rounded border border-dashed border-[var(--border)] px-2 py-1.5 text-left text-[11px] text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text)]" onClick={() => { setStep(resumeAt); setResumeDismissed(true); }}>
            Been here before? Resume at step {resumeAt + 1} — {TOUR_STEPS[resumeAt].title}
          </button>
        )}
        {/* The step dots (the progress at a glance — the furthest-reached dots stay tinted). */}
        <div className="mt-2 flex items-center justify-center gap-1.5" aria-hidden>
          {TOUR_STEPS.map((entry, index) => (
            <span key={entry.title} className={`h-1.5 w-1.5 rounded-full ${index === step ? "bg-[var(--primary)]" : index <= furthest ? "bg-[color-mix(in_srgb,var(--primary)_45%,var(--border))]" : "bg-[var(--border)]"}`} />
          ))}
        </div>
      </div>
    </div>
  );
}
