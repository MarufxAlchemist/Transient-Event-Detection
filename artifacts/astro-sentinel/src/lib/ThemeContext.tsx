import React, { createContext, useContext, useEffect, useState } from "react";

/**
 * Colour palettes — an accent + surface hue laid on top of light/dark mode.
 * Each id maps to a `[data-theme="<id>"]` block in index.css; "midnight" is the
 * default and has no block (it is the base :root / .dark palette). `swatch` is a
 * representative accent colour used only for the picker chips in Settings.
 */
export const PALETTES = [
  { id: "midnight", label: "Midnight", swatch: "#8b6df0" },
  { id: "slate", label: "Slate", swatch: "#5b93d6" },
  { id: "teal", label: "Teal", swatch: "#3fc4b6" },
  { id: "sage", label: "Sage", swatch: "#6cbd8a" },
  { id: "ochre", label: "Ochre", swatch: "#d49b45" },
  { id: "mauve", label: "Mauve", swatch: "#b589cf" },
  { id: "graphite", label: "Graphite", swatch: "#8294aa" },
] as const;

export type PaletteId = (typeof PALETTES)[number]["id"];

const DEFAULT_PALETTE: PaletteId = "midnight";

interface ThemeContextType {
  isDark: boolean;
  toggleTheme: () => void;
  palette: PaletteId;
  setPalette: (p: PaletteId) => void;
}

const ThemeContext = createContext<ThemeContextType>({
  isDark: true,
  toggleTheme: () => {},
  palette: DEFAULT_PALETTE,
  setPalette: () => {},
});

const STORAGE_KEY = "astrosentinel_theme";
const PALETTE_KEY = "astrosentinel_palette";

/** The palette to start with: an explicit past choice, else the default. */
function initialPalette(): PaletteId {
  try {
    const stored = localStorage.getItem(PALETTE_KEY);
    if (stored && PALETTES.some((p) => p.id === stored)) return stored as PaletteId;
  } catch {
    // Storage unavailable — fall through to the default.
  }
  return DEFAULT_PALETTE;
}

/**
 * The theme to start with.
 *
 * Order: an explicit past choice, then the operating system's preference,
 * then light. Before this the theme was plain useState(false), so every
 * reload threw the choice away and snapped back to light — on a dashboard
 * people leave open on a wall display overnight.
 *
 * Every storage access is guarded. localStorage throws outright in some
 * contexts (private windows with site data blocked, embedded previews), and
 * an exception here would take the whole provider — and therefore the app —
 * down before first paint.
 */
function initialIsDark(): boolean {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "dark") return true;
    if (stored === "light") return false;
  } catch {
    // Storage unavailable — fall through to the system preference.
  }

  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [isDark, setIsDark] = useState(initialIsDark);
  const [palette, setPalette] = useState<PaletteId>(initialPalette);

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }

    // Persisted on change rather than in the toggle, so a theme set by any
    // other means is saved too.
    try {
      localStorage.setItem(STORAGE_KEY, isDark ? "dark" : "light");
    } catch {
      // A preference that cannot be saved is not worth breaking the page for;
      // the theme still applies for this session.
    }
  }, [isDark]);

  // The palette is a separate axis from light/dark: it sets data-theme on
  // <html>, which the [data-theme="…"] blocks in index.css key off, and works
  // in both modes.
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", palette);
    try {
      localStorage.setItem(PALETTE_KEY, palette);
    } catch {
      // Same tolerance as the mode above — a palette that cannot be saved still
      // applies for this session.
    }
  }, [palette]);

  const toggleTheme = () => setIsDark((prev) => !prev);

  return (
    <ThemeContext.Provider value={{ isDark, toggleTheme, palette, setPalette }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
