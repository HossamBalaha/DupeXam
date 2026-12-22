"use client";

/** The styled-tooltip runtime layer (the tooltip-discipline contract): EVERY native `title` attribute in the workbench — the duplicate rows' paths, the gallery tiles' paths, the toolbar hints, the criteria "?" cards, the badges, the chips — renders through the app's OWN tooltip card instead of the operating system's unstyled black box. One document-level layer replaces them all at runtime: a pointerover that lands on any titled element lifts the title, dwells, then shows the styled card near the cursor; leaving the element restores the attribute and hides the card; focusin/focusout give keyboard users the same card; Escape and scroll dismiss it. The Interface setting (hint tooltips off) gates the whole layer from ONE place — `document.documentElement.dataset.hints` — the same flag the menubar's own Hint wrapper reads, so turning the setting off leaves NO hover card anywhere. The card is click-inert (pointer-events: none): a card caught open over a dialog can never eat the outside click that should have dismissed it. */
import * as React from "react";

/** The open delay (the native title's own dwell feel — an instant card on every grazing hover is noise, not help). */
const OPEN_DELAY_MS = 340;

/** The viewport clamp margin (the card never touches an edge). */
const EDGE_MARGIN = 8;

/** The card's width budget (long paths wrap instead of stretching across the screen). */
const CARD_WIDTH = 340;

/** One styled-tooltip layer mounted once per shell (the workbench and the site each mount one). */
export function StyledTooltips() {
  // The card state (the lifted element, the text, the anchor point, the anchor kind).
  const [card, setCard] = React.useState<{ Text: string; X: number; Y: number; Side: "top" | "bottom" } | null>(null);
  // The lifted-title registry (element → its original title — the restore is exact).
  const lifted = React.useRef(new WeakMap<HTMLElement, string>());
  // The element whose title is currently lifted (null when no card is live).
  const current = React.useRef<HTMLElement | null>(null);
  // The open timer (the dwell delay — cancelled on early leave).
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // The pending target + text while the dwell timer runs.
  const pending = React.useRef<{ Element: HTMLElement; Text: string; X: number; Y: number } | null>(null);

  // The hints gate (the same dataset flag the menubar's Hint wrapper reads — one setting, every tooltip surface).
  const hintsOn = () => document.documentElement.dataset.hints !== "off";

  // The restore + dismiss (one function for every dismissal path: pointer leave, blur, Escape, scroll, unmount).
  const dismiss = React.useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    pending.current = null;
    // The restore (the lifted title returns verbatim — the native tooltip stays the screen-reader and next-hover fallback).
    const element = current.current;
    if (element && element.isConnected) {
      const original = lifted.current.get(element);
      if (original !== undefined) {
        element.setAttribute("title", original);
      }
      element.removeAttribute("data-styled-tip");
    }
    current.current = null;
    setCard(null);
  }, []);

  // The timer teardown on unmount.
  React.useEffect(() => {
    return () => {
      if (timer.current) {
        clearTimeout(timer.current);
      }
    };
  }, []);

  // The show path (shared by the pointer and the keyboard): lift the title, remember the element, paint the card.
  const show = React.useCallback((element: HTMLElement, text: string, anchorX: number, anchorY: number, fromKeyboard: boolean) => {
    // The lift (the native card must never race the styled one — the attribute is off for as long as ours is live).
    if (!element.hasAttribute("data-styled-tip")) {
      lifted.current.set(element, element.getAttribute("title") ?? text);
      element.setAttribute("data-styled-tip", "");
      element.removeAttribute("title");
    }
    current.current = element;
    // The geometry (the keyboard card anchors its element's box; the pointer card anchors the cursor).
    const rect = element.getBoundingClientRect();
    const side = fromKeyboard || anchorY > window.innerHeight * 0.62 ? "top" : "bottom";
    const x = fromKeyboard ? rect.left + rect.width / 2 : anchorX;
    const y = fromKeyboard ? (side === "top" ? rect.top - 6 : rect.bottom + 6) : anchorY;
    setCard({ Text: text, X: x, Y: y, Side: side });
  }, []);

  // The document-level listeners (capture phase — one layer sees every element, zero per-callsite wiring anywhere in the app).
  React.useEffect(() => {
    // The dwell-open for the pointer (a titled element discovered on pointerover opens after the delay; a move to another titled element re-targets the pending entry).
    const onPointerOver = (event: PointerEvent) => {
      if (!hintsOn() || event.pointerType === "touch") {
        return;
      }
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      const target = (event.target as Element | null)?.closest?.("[title]") as HTMLElement | null;
      if (!target) {
        pending.current = null;
        return;
      }
      const text = target.getAttribute("title") ?? "";
      if (!text.trim()) {
        pending.current = null;
        return;
      }
      pending.current = { Element: target, Text: text, X: event.clientX, Y: event.clientY };
      timer.current = setTimeout(() => {
        const entry = pending.current;
        pending.current = null;
        if (entry) {
          show(entry.Element, entry.Text, entry.X, entry.Y, false);
        }
      }, OPEN_DELAY_MS);
    };
    // The leave dismissal (a pointerout whose next target sits OUTSIDE the lifted element dismisses; a hop across the element's own children keeps the card).
    const onPointerOut = (event: PointerEvent) => {
      const liftedElement = current.current;
      if (liftedElement) {
        const next = event.relatedTarget as Node | null;
        if (next && liftedElement.contains(next)) {
          return;
        }
      }
      dismiss();
    };
    // The keyboard open (a real Tab/Arrow landing on a titled focusable element opens the same card — a dialog's programmatic autofocus does not fake a keypress, so the phantom-open path stays closed).
    const onFocusIn = (event: FocusEvent) => {
      if (!hintsOn()) {
        return;
      }
      const target = (event.target as Element | null)?.closest?.("[title]") as HTMLElement | null;
      if (!target) {
        return;
      }
      const text = target.getAttribute("title") ?? "";
      if (text.trim()) {
        show(target, text, 0, 0, true);
      }
    };
    // The blur dismissal.
    const onFocusOut = (event: FocusEvent) => {
      const liftedElement = current.current;
      if (liftedElement && event.relatedTarget && liftedElement.contains(event.relatedTarget as Node)) {
        return;
      }
      dismiss();
    };
    // The scroll dismissal (a card anchored to a scrolled-away element is wrong; the next hover re-anchors).
    const onScroll = () => {
      dismiss();
    };
    // The Escape dismissal.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismiss();
      }
    };
    document.addEventListener("pointerover", onPointerOver, { capture: true });
    document.addEventListener("pointerout", onPointerOut, { capture: true });
    document.addEventListener("focusin", onFocusIn, { capture: true });
    document.addEventListener("focusout", onFocusOut, { capture: true });
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    document.addEventListener("keydown", onKey, { capture: true });
    return () => {
      document.removeEventListener("pointerover", onPointerOver, { capture: true });
      document.removeEventListener("pointerout", onPointerOut, { capture: true });
      document.removeEventListener("focusin", onFocusIn, { capture: true });
      document.removeEventListener("focusout", onFocusOut, { capture: true });
      window.removeEventListener("scroll", onScroll, { capture: true });
      document.removeEventListener("keydown", onKey, { capture: true });
    };
  }, [show, dismiss]);

  // The card render (a fixed, click-inert layer at the top of the stacking order — it can never intercept a click, and it follows nothing but its anchor).
  if (!card) {
    return null;
  }
  // The clamped anchor (the card never leaves the viewport, whichever side it opens on).
  const left = Math.min(Math.max(card.X - CARD_WIDTH / 2, EDGE_MARGIN), Math.max(EDGE_MARGIN, window.innerWidth - CARD_WIDTH - EDGE_MARGIN));
  const top = card.Side === "top" ? Math.max(card.Y, EDGE_MARGIN) : Math.min(card.Y + 14, window.innerHeight - EDGE_MARGIN - 24);
  return (
    <div
      role="tooltip"
      className="dupexam-styled-tip pointer-events-none fixed z-[999] rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--text)] shadow-lg"
      style={{ left, top: card.Side === "top" ? top : top, transform: card.Side === "top" ? "translateY(-100%)" : undefined, maxWidth: CARD_WIDTH }}
    >
      <span className="block whitespace-pre-wrap break-words">{card.Text}</span>
    </div>
  );
}
