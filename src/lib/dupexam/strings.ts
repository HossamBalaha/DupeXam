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

/** The string accessor (falls back to the key itself — the English value first, then the active locale's override, then the key: the standard i18n fallback chain). */
export function UseString(key: string): string {
  return ActiveLocalePack()?.[key] ?? STRINGS[key] ?? key;
}

/** One interface locale pack (the phased UI-chrome i18n contract: the menubar, the sidebar and the dialog titles — the surfaces that already render through this table — carry the translations; the deep surfaces (the engine's log lines, the disposition reports) stay English-first by design and say so in the docs). */
export interface LocalePack {
  /** The locale id (the BCP-47 tag). */
  Id: string;
  /** The display label (its own language's name — what the settings row shows). */
  Label: string;
  /** The per-key overrides (a key absent here falls back to the English table). */
  Strings: Record<string, string>;
}

/** The built-in locale registry (English ships as the base table itself; the three top-requested companions ride here — partial packs are the contract, not a defect: every missing key falls back to English). */
export const LOCALE_PACKS: LocalePack[] = [
  { Id: "en", Label: "English", Strings: {} },
  {
    Id: "es",
    Label: "Español",
    Strings: {
      "file.scan": "Escanear las carpetas concedidas",
      "file.pause": "Pausar el escaneo",
      "file.resume": "Reanudar el escaneo",
      "file.cancel": "Cancelar el escaneo",
      "file.operations": "Historial de operaciones…",
      "file.recovery": "Recuperación…",
      "edit.pattern": "Seleccionar por patrón…",
      "edit.invert": "Invertir la selección",
      "edit.clear": "Limpiar la selección",
      "view.output": "Panel de salida",
      "view.sidebar": "Barra de fuentes",
      "view.dark": "Modo oscuro",
      "view.settings": "Ajustes…",
      "tools.log": "Registro…",
      "tools.treemap": "Espacio desperdiciado por carpeta…",
      "tools.palette": "Paleta de comandos…",
      "window.reset": "Restablecer el diseño (tamaños, paneles, pestaña)",
      "help.docs": "Leer la documentación",
      "help.about": "Acerca de DupeXam",
      "sidebar.roots": "Carpetas raíz",
      "sidebar.addRoot": "+ Añadir",
      "sidebar.presets": "Preajustes de escaneo",
      "sidebar.criteria": "Criterios",
      "sidebar.run": "Ejecutar",
      "dialog.strategies": "Estrategias de selección",
      "dialog.recovery": "Recuperación",
      "dialog.operations": "Historial de operaciones",
      "dialog.log": "Registro",
      "dialog.move": "Mover lo seleccionado a una carpeta",
      "dialog.trash": "Enviar lo seleccionado a la papelera",
      "dialog.delete": "Eliminar los archivos seleccionados",
    },
  },
  {
    Id: "fr",
    Label: "Français",
    Strings: {
      "file.scan": "Analyser les dossiers accordés",
      "file.pause": "Mettre l'analyse en pause",
      "file.resume": "Reprendre l'analyse",
      "file.cancel": "Annuler l'analyse",
      "file.operations": "Historique des opérations…",
      "file.recovery": "Récupération…",
      "edit.pattern": "Sélectionner par motif…",
      "edit.invert": "Inverser la sélection",
      "edit.clear": "Effacer la sélection",
      "view.output": "Panneau de sortie",
      "view.sidebar": "Barre des sources",
      "view.dark": "Mode sombre",
      "view.settings": "Réglages…",
      "tools.log": "Journal…",
      "tools.treemap": "Espace perdu par dossier…",
      "tools.palette": "Palette de commandes…",
      "window.reset": "Réinitialiser la disposition (tailles, panneaux, onglet)",
      "help.docs": "Lire la documentation",
      "help.about": "À propos de DupeXam",
      "sidebar.roots": "Dossiers racine",
      "sidebar.addRoot": "+ Ajouter",
      "sidebar.presets": "Préréglages d'analyse",
      "sidebar.criteria": "Critères",
      "sidebar.run": "Lancer",
      "dialog.strategies": "Stratégies de sélection",
      "dialog.recovery": "Récupération",
      "dialog.operations": "Historique des opérations",
      "dialog.log": "Journal",
      "dialog.move": "Déplacer la sélection vers un dossier",
      "dialog.trash": "Mettre la sélection à la corbeille",
      "dialog.delete": "Supprimer les fichiers sélectionnés",
    },
  },
  {
    Id: "de",
    Label: "Deutsch",
    Strings: {
      "file.scan": "Die erteilten Ordner durchsuchen",
      "file.pause": "Suche pausieren",
      "file.resume": "Suche fortsetzen",
      "file.cancel": "Suche abbrechen",
      "file.operations": "Vorgangsverlauf…",
      "file.recovery": "Wiederherstellung…",
      "edit.pattern": "Nach Muster auswählen…",
      "edit.invert": "Auswahl umkehren",
      "edit.clear": "Auswahl leeren",
      "view.output": "Ausgabefenster",
      "view.sidebar": "Quellenleiste",
      "view.dark": "Dunkelmodus",
      "view.settings": "Einstellungen…",
      "tools.log": "Protokoll…",
      "tools.treemap": "Verschwendeter Speicher nach Ordner…",
      "tools.palette": "Befehlspalette…",
      "window.reset": "Layout zurücksetzen (Größen, Fenster, Register)",
      "help.docs": "Dokumentation lesen",
      "help.about": "Über DupeXam",
      "sidebar.roots": "Stammordner",
      "sidebar.addRoot": "+ Hinzufügen",
      "sidebar.presets": "Suchvoreinstellungen",
      "sidebar.criteria": "Kriterien",
      "sidebar.run": "Starten",
      "dialog.strategies": "Auswahlstrategien",
      "dialog.recovery": "Wiederherstellung",
      "dialog.operations": "Vorgangsverlauf",
      "dialog.log": "Protokoll",
      "dialog.move": "Auswahl in einen Ordner verschieben",
      "dialog.trash": "Auswahl in den Papierkorb",
      "dialog.delete": "Ausgewählte Dateien löschen",
    },
  },
];

/** The active locale pack (the module-scoped slot the settings write through SetInterfaceLocale; null = English, the base table). */
let activeLocale: LocalePack | null = null;

/** The active pack lookup (null means the English base). */
export function ActiveLocalePack(): LocalePack | null {
  return activeLocale;
}

/** Set the interface locale (the settings row and the boot script call this; an unknown id falls back to English). Reading the stored choice early keeps the chrome labels localized from the first paint. */
export function SetInterfaceLocale(localeId: string): void {
  activeLocale = LOCALE_PACKS.find((pack) => pack.Id === localeId && pack.Id !== "en") ?? null;
}

/** The interface-locale settings key (the settings schema's ui block persists the id; the boot script reads it before paint). */
export const INTERFACE_LOCALE_KEY = "ui.interfaceLocale";
