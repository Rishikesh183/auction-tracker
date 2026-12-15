// Accent themes for the header theme picker. CSS lives in app/globals.css
// (:root[data-theme="..."]); gold is the default and sets no attribute.

export const THEMES = [
    { id: 'gold', label: 'Gold', swatch: '#f2b33d' },
    { id: 'ocean', label: 'Ocean', swatch: '#4ea8f5' },
    { id: 'violet', label: 'Violet', swatch: '#a78bfa' },
    { id: 'teal', label: 'Teal', swatch: '#2dd4bf' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];

export const THEME_KEY = 'cm-theme';
export const DEFAULT_THEME: ThemeId = 'gold';

export function isThemeId(v: unknown): v is ThemeId {
    return THEMES.some((t) => t.id === v);
}

/** Apply to <html> without persisting. */
export function applyTheme(id: ThemeId) {
    const root = document.documentElement;
    if (id === DEFAULT_THEME) root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', id);
}

/**
 * Runs inline in <head> before first paint so a saved theme never flashes gold.
 * Kept tiny and self-contained; unknown values are ignored.
 */
export const THEME_INIT_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t&&t!==${JSON.stringify(
    DEFAULT_THEME
)}&&${JSON.stringify(THEMES.map((t) => t.id))}.indexOf(t)>-1)document.documentElement.setAttribute('data-theme',t)}catch(e){}`;
