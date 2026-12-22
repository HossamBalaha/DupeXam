"use client";

/** The shared focus-trap primitive — the one hook every hand-rolled overlay mounts (the technique-explanation modal, the image lightbox, the batch-rename dialog). The kit's contract: a per-overlay hand-rolled trap regresses, so ONE hook owns the behavior: on open it moves the focus inside, keeps Tab cycling among the overlay's own focusable elements (the focus can never escape behind the dialog to the page underneath), and on close it restores the focus to the invoker. The Radix dialogs carry their own trap — only the hand-rolled divs need this. */

import * as React from "react";

/** The focusable-element selector (the standard interactive set, minus the disabled). */
const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Trap the Tab cycle inside one overlay: attach the returned ref to the overlay's root element. The trap activates while `open` stands and restores the invoker's focus on close. */
export function useFocusTrap(open: boolean): React.RefObject<HTMLDivElement | null> {
  // The overlay root ref (the caller attaches it).
  const ref = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    // The closed pass (nothing traps).
    if (!open) {
      return;
    }
    const node = ref.current;
    if (!node) {
      return;
    }
    // The invoker's focus (restored on close — the layer-dismissal contract).
    const invoker = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // The focusable set inside THIS overlay.
    const focusables = () => Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((element) => element.offsetParent !== null || element === document.activeElement);
    // The initial focus: the first focusable element, else the container itself (an image-only lightbox gets a tabbable root so Escape/Tab still behave).
    const items = focusables();
    if (items.length > 0) {
      items[0].focus();
    } else {
      node.tabIndex = -1;
      node.focus();
    }
    // The Tab cycle: the focus wraps at both ends, never escaping behind the overlay.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab") {
        return;
      }
      const list = focusables();
      if (list.length === 0) {
        event.preventDefault();
        node.focus();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === node)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || active === node)) {
        event.preventDefault();
        first.focus();
      }
    };
    node.addEventListener("keydown", onKey);
    return () => {
      node.removeEventListener("keydown", onKey);
      // The invoker restore (a destroyed invoker focuses nothing — the guard holds).
      if (invoker && document.contains(invoker)) {
        invoker.focus();
      }
    };
  }, [open]);
  return ref;
}
