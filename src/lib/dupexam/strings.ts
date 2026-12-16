/** The central string table — the i18n seam every surface renders through: the menubar's labels, the sidebar's sections and the dialogs' titles all flow through one accessor. A translation replaces the values, never the JSX. */

/** The full string table (the menubar + the sidebar + the dialog titles). */
export const STRINGS: Record<string, string> = {
  // The File menu.
  "file.scanSetup": "Scan setup…",
  "file.runWizard": "Run the app wizard…",
  "file.scan": "Scan the granted roots",
  "file.pause": "Pause the scan",
  "file.resume": "Resume the scan",
  "file.cancel": "Cancel the scan",
  "file.exports": "Export results",
  "file.operations": "Operation history…",
  "file.recovery": "Recovery…",
  // The Edit menu.
  "edit.pattern": "Select by pattern…",
  "edit.copyish": "Select copy-ish names",
  "edit.all": "Select all but the keepers",
  "edit.invert": "Invert selection",
  "edit.clear": "Clear selection",
  "edit.clearFilter": "Clear the results filter",
  // The View menu.
  "view.tabScan": "Scan tab",
  "view.tabResults": "Results tab",
  "view.grouped": "Grouped results (uncheck for flat)",
  "view.output": "Output panel",
  "view.sidebar": "Sources sidebar",
  "view.dark": "Dark mode",
  "view.theme": "Theme",
  "view.settings": "Settings…",
  // The Tools menu.
  "tools.strategies": "Strategies…",
  "tools.recovery": "Recovery…",
  "tools.operations": "Operation history…",
  "tools.log": "Log…",
  "tools.treemap": "Wasted by folder…",
  "tools.palette": "Command palette…",
  "tools.shortcuts": "Keyboard shortcuts",
  "tools.tour": "Show the guided tour",
  // The Window menu.
  "window.reset": "Reset the layout (sizes, panels, tab)",
  // The Help menu.
  "help.gettingStarted": "Getting started",
  "help.wizard": "Run the app wizard",
  "help.corpus": "Rehearse safely with the test corpus…",
  "help.docs": "Read the docs",
  "help.github": "View on GitHub",
  "help.releases": "View releases",
  "help.author": "About the author",
  "help.about": "About DupeXam",
  // The dialog titles.
  // The Sources sidebar.
  "sidebar.roots": "Folder roots",
  "sidebar.addRoot": "+ Add",
  "sidebar.dropRoots": "Drag & drop folders here to add roots",
  "sidebar.presets": "Scan presets",
  "sidebar.criteria": "Criteria",
  "sidebar.minSize": "Min size",
  "sidebar.maxSize": "Max size",
  "sidebar.extensions": "Extensions",
  "sidebar.exclude": "Exclude",
  "sidebar.includes": "Includes",
  "sidebar.skipHidden": "Skip hidden",
  "sidebar.skipZero": "Skip zero-byte",
  "sidebar.similar": "Similar match",
  "sidebar.minScore": "Min score",
  "sidebar.timeHorizon": "Time horizon",
  "sidebar.verifyBytes": "Verify bytes",
  "sidebar.run": "Run",
  "sidebar.rerun": "Re-run with the changed filters (no re-hash)",
  // The dialog titles.
  "dialog.strategies": "Selection strategies",
  "dialog.corpus": "Rehearse safely with the test corpus",
  "dialog.recovery": "Recovery",
  "dialog.operations": "Operation history",
  "dialog.log": "Log",
  "dialog.treemap": "Wasted by folder",
  "dialog.move": "Move selected to a folder",
  "dialog.trash": "Trash selected files",
  "dialog.delete": "Delete selected files",
};

/** The string accessor (falls back to the key itself, the standard i18n convention). */
export function UseString(key: string): string {
  return STRINGS[key] ?? key;
}
