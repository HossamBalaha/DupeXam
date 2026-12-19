/** The organizer's analysis-in-flight flag — a module-level LEAF (no component, no CSS) so the preview menu action can read it from ide-actions without dragging the whole organizer dialog (and its katex CSS import chain) into non-component modules. The dialog sets it true when an analysis starts and clears it on every exit path; the preview menu's race guard reads it so a "Cluster Preview" click during a running analysis gets the honest "still running" answer instead of the FALSE "no analysis yet" the completion race produced (the click landed in the millisecond between the analysis finishing and the session landing). */
let organizerAnalyzing = false;

/** Raise the flag (the analysis started). */
export function SetOrganizerAnalyzing(value: boolean): void {
  organizerAnalyzing = value;
}

/** The analysis-in-flight probe (the preview menu action's race guard). */
export function IsOrganizerAnalyzing(): boolean {
  return organizerAnalyzing;
}
