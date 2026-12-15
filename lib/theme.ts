// Light / dark mode. Dark is the default (no attribute); light sets
// <html data-theme="light">. CSS tokens live in app/globals.css.

export type Mode = 'dark' | 'light';

export const THEME_KEY = 'cm-theme';

/** Browser UI colour (address bar on phones) per mode: the page background. */
const THEME_COLOR: Record<Mode, string> = { dark: '#0a0b0d', light: '#f4f5f7' };

export function readMode(): Mode {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

export function applyMode(mode: Mode) {
    const root = document.documentElement;
    if (mode === 'light') root.setAttribute('data-theme', 'light');
    else root.removeAttribute('data-theme');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[mode]);
}

/**
 * Runs inline in <head> before first paint so a saved light mode never flashes dark.
 * The theme-color meta may not exist yet at that point, so it is synced again on load.
 */
export const THEME_INIT_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(THEME_KEY)})==='light'){document.documentElement.setAttribute('data-theme','light');document.addEventListener('DOMContentLoaded',function(){var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content',${JSON.stringify(THEME_COLOR.light)})})}}catch(e){}`;
