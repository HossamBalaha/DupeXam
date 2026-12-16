/** The theme registry: 21 interface themes serialized to CSS variables. */

/** One theme definition. */
export interface ThemeDef {
  /** The stable id (the data-theme attribute value). */
  Id: string;
  /** The display label. */
  Label: string;
  /** The base mode. */
  Dark: boolean;
  /** The token values. */
  Bg: string;
  Surface: string;
  SurfaceHover: string;
  Border: string;
  Text: string;
  TextMuted: string;
  Primary: string;
  PrimaryForeground: string;
  Success: string;
  Warning: string;
  Danger: string;
}

/** The 21 themes. */
export const THEMES: ThemeDef[] = [
  { Id: "dupexam-light", Label: "DupeXam Light", Dark: false, Bg: "#f7f8f9", Surface: "#ffffff", SurfaceHover: "#eef0f2", Border: "#d7dbe0", Text: "#1c2128", TextMuted: "#5d6673", Primary: "#0f7b6c", PrimaryForeground: "#ffffff", Success: "#1a7f37", Warning: "#9a6700", Danger: "#cf222e" },
  { Id: "dupexam-dark", Label: "DupeXam Dark", Dark: true, Bg: "#0e1116", Surface: "#161b22", SurfaceHover: "#1f2630", Border: "#2d3540", Text: "#e6edf3", TextMuted: "#8b959f", Primary: "#2dd4a7", PrimaryForeground: "#052e22", Success: "#3fb950", Warning: "#d29922", Danger: "#f85149" },
  { Id: "github-light", Label: "GitHub Light", Dark: false, Bg: "#ffffff", Surface: "#f6f8fa", SurfaceHover: "#eaeef2", Border: "#d0d7de", Text: "#1f2328", TextMuted: "#656d76", Primary: "#0969da", PrimaryForeground: "#ffffff", Success: "#1a7f37", Warning: "#9a6700", Danger: "#cf222e" },
  { Id: "github-dark", Label: "GitHub Dark", Dark: true, Bg: "#0d1117", Surface: "#161b22", SurfaceHover: "#1f2630", Border: "#30363d", Text: "#e6edf3", TextMuted: "#8b949e", Primary: "#10b981", PrimaryForeground: "#052e22", Success: "#3fb950", Warning: "#d29922", Danger: "#f85149" },
  { Id: "catppuccin-latte", Label: "Catppuccin Latte", Dark: false, Bg: "#eff1f5", Surface: "#e6e9ef", SurfaceHover: "#dce0e8", Border: "#bcc0cc", Text: "#4c4f69", TextMuted: "#7c7f93", Primary: "#8839ef", PrimaryForeground: "#eff1f5", Success: "#40a02f", Warning: "#df8e1d", Danger: "#d20f39" },
  { Id: "catppuccin-mocha", Label: "Catppuccin Mocha", Dark: true, Bg: "#1e1e2e", Surface: "#181825", SurfaceHover: "#24243a", Border: "#45475a", Text: "#cdd6f4", TextMuted: "#9399b2", Primary: "#cba6f7", PrimaryForeground: "#1e1e2e", Success: "#a6e3a1", Warning: "#f9e2af", Danger: "#f38ba8" },
  { Id: "dracula", Label: "Dracula", Dark: true, Bg: "#282a36", Surface: "#343746", SurfaceHover: "#44475a", Border: "#4c5166", Text: "#f8f8f2", TextMuted: "#a3a5b5", Primary: "#bd93f9", PrimaryForeground: "#282a36", Success: "#50fa7b", Warning: "#f1fa8c", Danger: "#ff5555" },
  { Id: "nord", Label: "Nord", Dark: true, Bg: "#2e3440", Surface: "#3b4252", SurfaceHover: "#434c5e", Border: "#4c566a", Text: "#eceff4", TextMuted: "#b9c0cc", Primary: "#88c0d0", PrimaryForeground: "#2e3440", Success: "#a3be8c", Warning: "#ebcb8b", Danger: "#bf616a" },
  { Id: "nord-light", Label: "Nord Light", Dark: false, Bg: "#f2f4f8", Surface: "#e5e9f0", SurfaceHover: "#d8dee9", Border: "#c0cad8", Text: "#2e3440", TextMuted: "#5e6572", Primary: "#5e81ac", PrimaryForeground: "#eceff4", Success: "#3b7a57", Warning: "#b08d3f", Danger: "#bf4867" },
  { Id: "paper-sepia", Label: "Paper Sepia", Dark: false, Bg: "#f6f0e4", Surface: "#efe7d6", SurfaceHover: "#e6d9c2", Border: "#d3c4a5", Text: "#3f3728", TextMuted: "#7a6d54", Primary: "#8a6d3b", PrimaryForeground: "#f6f0e4", Success: "#5a7d4f", Warning: "#a86f32", Danger: "#a24936" },
  { Id: "gruvbox-light", Label: "Gruvbox Light", Dark: false, Bg: "#fbf1c7", Surface: "#f2e5bc", SurfaceHover: "#ebdbb2", Border: "#d5c4a1", Text: "#3c3836", TextMuted: "#7c6f64", Primary: "#b57614", PrimaryForeground: "#fbf1c7", Success: "#79740e", Warning: "#af3a03", Danger: "#9d0006" },
  { Id: "gruvbox-dark", Label: "Gruvbox Dark", Dark: true, Bg: "#282828", Surface: "#32302f", SurfaceHover: "#3c3836", Border: "#504945", Text: "#ebdbb2", TextMuted: "#bdae93", Primary: "#fe8019", PrimaryForeground: "#282828", Success: "#b8bb26", Warning: "#fabd2f", Danger: "#fb4934" },
  { Id: "solarized-light", Label: "Solarized Light", Dark: false, Bg: "#fdf6e3", Surface: "#eee8d5", SurfaceHover: "#e4ddc8", Border: "#d3cdb6", Text: "#073642", TextMuted: "#657b83", Primary: "#268bd2", PrimaryForeground: "#fdf6e3", Success: "#859900", Warning: "#b58900", Danger: "#dc322f" },
  { Id: "solarized-dark", Label: "Solarized Dark", Dark: true, Bg: "#002b36", Surface: "#073642", SurfaceHover: "#0e4552", Border: "#1d4752", Text: "#93a1a1", TextMuted: "#7d9596", Primary: "#2aa198", PrimaryForeground: "#002b36", Success: "#859900", Warning: "#b58900", Danger: "#dc322f" },
  { Id: "cyberpunk", Label: "Cyberpunk", Dark: true, Bg: "#0f0a1e", Surface: "#1a1230", SurfaceHover: "#251a45", Border: "#3d2a63", Text: "#e8e0ff", TextMuted: "#9a8cc2", Primary: "#ff2a97", PrimaryForeground: "#0f0a1e", Success: "#00ffa3", Warning: "#ffe066", Danger: "#ff5100" },
  { Id: "matrix", Label: "Matrix", Dark: true, Bg: "#000800", Surface: "#041804", SurfaceHover: "#0a260a", Border: "#1b3a1b", Text: "#c8f5c8", TextMuted: "#6f9d6f", Primary: "#00ff41", PrimaryForeground: "#000800", Success: "#00ff41", Warning: "#aacc00", Danger: "#ff4b4b" },
  { Id: "blueprint", Label: "Blueprint", Dark: true, Bg: "#0b2a4a", Surface: "#12365c", SurfaceHover: "#1c4570", Border: "#2c5a8a", Text: "#dce8f5", TextMuted: "#8fb4d9", Primary: "#4fd6ff", PrimaryForeground: "#0b2a4a", Success: "#58d68d", Warning: "#f5b041", Danger: "#ff6b6b" },
  { Id: "rosewood", Label: "Rosewood", Dark: true, Bg: "#241a1f", Surface: "#302329", SurfaceHover: "#3d2b33", Border: "#563d47", Text: "#f0dde3", TextMuted: "#b59aa5", Primary: "#e56b8c", PrimaryForeground: "#241a1f", Success: "#9ece6a", Warning: "#e0c160", Danger: "#ff757f" },
  { Id: "alabaster", Label: "Alabaster", Dark: false, Bg: "#f7f7f8", Surface: "#ffffff", SurfaceHover: "#ececed", Border: "#dbdbde", Text: "#313235", TextMuted: "#6e7377", Primary: "#4a6ee0", PrimaryForeground: "#ffffff", Success: "#389c55", Warning: "#c2a032", Danger: "#d65561" },
  { Id: "high-contrast-light", Label: "High Contrast Light", Dark: false, Bg: "#ffffff", Surface: "#ffffff", SurfaceHover: "#e9e9e9", Border: "#000000", Text: "#000000", TextMuted: "#333333", Primary: "#000000", PrimaryForeground: "#ffffff", Success: "#006600", Warning: "#8a6d00", Danger: "#cc0000" },
  { Id: "high-contrast-dark", Label: "High Contrast Dark", Dark: true, Bg: "#000000", Surface: "#000000", SurfaceHover: "#1a1a1a", Border: "#ffffff", Text: "#ffffff", TextMuted: "#cccccc", Primary: "#00ff88", PrimaryForeground: "#000000", Success: "#00ff88", Warning: "#ffd866", Danger: "#ff4b4b" },
];

/** The custom-theme storage key (the user-authored theme persisted in localStorage). */
const CUSTOM_THEME_KEY = "dupexam.theme.custom";

/** Load the saved custom theme (null when none exists or the JSON is malformed). */
export function LoadCustomTheme(): ThemeDef | null {
  // The guarded read.
  try {
    const raw = localStorage.getItem(CUSTOM_THEME_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<ThemeDef>;
    if (!parsed || typeof parsed !== "object" || !parsed.Id) {
      return null;
    }
    // The baseline merge (a saved partial fills over the DupeXam Light base — a schema change never breaks the custom entry).
    const base = THEMES[0];
    return { ...base, ...parsed } as ThemeDef;
  } catch {
    return null;
  }
}

/** Save the custom theme (the registry stays static; the custom entry rides alongside). */
export function SaveCustomTheme(theme: ThemeDef): void {
  // The guarded write.
  try {
    localStorage.setItem(CUSTOM_THEME_KEY, JSON.stringify(theme));
  } catch {
    // Storage unavailable — the custom theme lives for this session only.
  }
}

/** Drop the custom theme. */
export function ClearCustomTheme(): void {
  // The guarded clear.
  try {
    localStorage.removeItem(CUSTOM_THEME_KEY);
  } catch {
    // Best-effort.
  }
}

/** The registry + custom overlay (the swatch grid and the pickers read THIS list; the static THEMES stays the canonical built-ins). */
export function AllThemes(): ThemeDef[] {
  // The custom entry replaces the tail.
  const custom = LoadCustomTheme();
  return custom ? [...THEMES, custom] : THEMES;
}

/** Find a theme (the custom entry first, then the registry; fallback: the first). */
export function FindTheme(id: string): ThemeDef {
  // The custom consult.
  const custom = LoadCustomTheme();
  if (custom && custom.Id === id) {
    return custom;
  }
  return THEMES.find((theme) => theme.Id === id) ?? THEMES[0];
}

/** The theme family of an id (light or dark — the custom entry carries its own flag). */
export function ThemeFamilyOf(id: string): "light" | "dark" {
  // The family read.
  return FindTheme(id).Dark ? "dark" : "light";
}

/** The default palette of a family (the switch target when the mode changes but the palette belongs to the other family). */
export function DefaultThemeForFamily(dark: boolean): string {
  // The family default id.
  return dark ? THEMES.find((theme) => theme.Dark)?.Id ?? THEMES[1].Id : THEMES.find((theme) => !theme.Dark)?.Id ?? THEMES[0].Id;
}

/** Serialize a theme onto :root as CSS variables (the ThemeToCssVars contract). */
export function ThemeToCssVars(theme: ThemeDef): void {
  // The html root style.
  const root = document.documentElement.style;
  // The app token family.
  root.setProperty("--bg", theme.Bg);
  root.setProperty("--surface", theme.Surface);
  root.setProperty("--surface-hover", theme.SurfaceHover);
  root.setProperty("--border", theme.Border);
  root.setProperty("--text", theme.Text);
  root.setProperty("--text-muted", theme.TextMuted);
  root.setProperty("--primary", theme.Primary);
  root.setProperty("--primary-foreground", theme.PrimaryForeground);
  root.setProperty("--success", theme.Success);
  root.setProperty("--warning", theme.Warning);
  root.setProperty("--danger", theme.Danger);
  root.setProperty("--skeleton-a", theme.SurfaceHover);
  root.setProperty("--skeleton-b", theme.Surface);
  // The full shadcn family so Radix controls re-color together (each token is set ONCE — the old block wrote --primary and --border twice).
  root.setProperty("--background", theme.Bg);
  root.setProperty("--foreground", theme.Text);
  root.setProperty("--card", theme.Surface);
  root.setProperty("--card-foreground", theme.Text);
  root.setProperty("--popover", theme.Surface);
  root.setProperty("--popover-foreground", theme.Text);
  root.setProperty("--secondary", theme.SurfaceHover);
  root.setProperty("--secondary-foreground", theme.Text);
  root.setProperty("--muted", theme.SurfaceHover);
  root.setProperty("--muted-foreground", theme.TextMuted);
  root.setProperty("--accent", theme.SurfaceHover);
  root.setProperty("--accent-foreground", theme.Text);
  root.setProperty("--destructive", theme.Danger);
  root.setProperty("--input", theme.Border);
  root.setProperty("--ring", theme.Primary);
  root.setProperty("--sidebar", theme.Surface);
  root.setProperty("--sidebar-foreground", theme.Text);
  root.setProperty("--sidebar-primary", theme.Primary);
  root.setProperty("--sidebar-primary-foreground", theme.PrimaryForeground);
  root.setProperty("--sidebar-accent", theme.SurfaceHover);
  root.setProperty("--sidebar-accent-foreground", theme.Text);
  root.setProperty("--sidebar-border", theme.Border);
  root.setProperty("--sidebar-ring", theme.Primary);
}
