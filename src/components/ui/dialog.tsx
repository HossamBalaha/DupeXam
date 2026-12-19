"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { XIcon } from "lucide-react";

import { cn } from "@/lib/utils";

/** A non-modal floating utility (ambient mixer, focus timer, clipboard
 *  history…) opts out of modal dismissal with this attribute on its
 *  root panel. Radix runs every dialog in modal mode: it freezes the
 *  page body (pointer-events: none) and closes the dialog on any
 *  outside interaction. Clicking the utility must instead CONTROL THE
 *  UTILITY — neither closing this dialog nor freezing the panel — so
 *  the guard below cancels dismissal when the interaction lands inside
 *  a [data-floating-utility] element. */
const FLOATING_UTILITY_SELECTOR = "[data-floating-utility]";

/** True when an interaction event targeted a floating utility panel —
 *  pointer and focus events both reach the guard through the composed
 *  path (the utility is NOT portaled, so Radix sees it as "outside"). */
function isFloatingUtilityInteraction(event: Event): boolean {
  const target = event.target;
  if (!(target instanceof Element)) return false;
  return target.closest(FLOATING_UTILITY_SELECTOR) !== null;
}

function Dialog({ ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn("data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50", className)}
      {...props}
    />
 );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  onInteractOutside,
 ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean;
}) {
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        onInteractOutside={(event) => {
          // A click (or focus move) into a floating utility must
          // control the UTILITY, not dismiss this modal — the
          // "mixer froze while Settings was open" report.
          if (isFloatingUtilityInteraction(event)) {
            event.preventDefault();
            return;
          }
          onInteractOutside?.(event);
        }}
        className={cn(
          "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] min-w-80 translate-x-[-50%] translate-y-[-50%] gap-4 overflow-x-hidden overflow-y-auto rounded-lg border p-6 shadow-lg duration-200 sm:max-w-lg",
          className,
 )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            /* The X is a SOLID chip: dialogs whose content runs edge to
                           edge (p-0 palettes, the settings shell) used to float the
                           bare glyph over the top-right control underneath — an
                           overlapping, half-hidden X. The bordered chip keeps it
                           visible and clickable above any content. */
            className="ring-offset-background focus:ring-ring data-[state=open]:bg-accent absolute top-3 right-3 z-[64] grid size-7 place-items-center rounded-md border border-border bg-background shadow-sm opacity-80 transition-all hover:opacity-100 hover:bg-accent focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
 )}
      </DialogPrimitive.Content>
    </DialogPortal>
 );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      /* pr-10: the header text NEVER flows under the X close chip
               (top-3 right-3, size-7) — titles and badges keep a guaranteed
               clearance column on every themed modal. */
      className={cn("flex flex-col gap-2 pr-10 text-center sm:text-left", className)}
      {...props}
    />
 );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="dialog-footer" className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />;
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title data-slot="dialog-title" className={cn("text-lg leading-none font-semibold", className)} {...props} />;
}

function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description data-slot="dialog-description" className={cn("text-muted-foreground text-sm", className)} {...props} />;
}

export { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogOverlay, DialogPortal, DialogTitle, DialogTrigger };
