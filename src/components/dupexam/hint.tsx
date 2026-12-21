"use client";

/** The hint wrapper (the IDE contract): a styled tooltip card on hover/focus — used by the menubar's right-cluster icon buttons. When hints are switched off (Settings ▸ Interface ▸ Hint tooltips) the child renders with no tooltip at all — the native title attribute is deliberately unused so the setting is honored everywhere. */
import * as React from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";

/** The provider must wrap the app once; the menubar mounts its own. */
export function HintProvider({ children }: { children: React.ReactNode }) {
  // The shared provider (the fast delay the IDE uses).
  return <TooltipPrimitive.Provider delayDuration={250}>{children}</TooltipPrimitive.Provider>;
}

/** One hint-wrapped control: the tooltip card shows the hint text on hover and focus. The Interface setting (hint tooltips off) gates EVERY Hint surface from HERE — the results ribbon, the criteria "?" cards and the menubar cluster all read this one wrapper, so turning the setting off leaves no stray hover cards live (the old Hint ignored the data attribute; only the menubar's own HintGate honored it). */
export function Hint({ hint, side = "bottom", children }: { hint: string; side?: "top" | "right" | "bottom" | "left"; children: React.ReactElement }) {
  // The mount gate — the first client render must match the server (tooltip-wrapped) so hydration never mismatches when the hints setting is off; the real gate applies one paint later through the effect.
  const [hintsMounted, setHintsMounted] = React.useState(false);
  React.useEffect(() => { setHintsMounted(true); }, []);
  const hintsOn = !hintsMounted ? true : document.documentElement.dataset.hints !== "off";
  // The bare control when the tooltips are off.
  if (!hintsOn) {
    return children;
  }
  // The wrapped control.
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content side={side} sideOffset={4} className="z-50 max-w-[280px] rounded-md border bg-[var(--surface)] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--text)] shadow-md data-[state=delayed-open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=delayed-open]:fade-in-0">
          {hint}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
 );
}
