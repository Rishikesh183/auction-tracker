'use client';

import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { applyMode, readMode, THEME_KEY, type Mode } from '@/lib/theme';

// <html data-theme> is the source of truth (set pre-paint, by toggle(), or by
// another tab via the storage event).
const CHANGE_EVENT = 'cm-theme-change';

function subscribe(cb: () => void) {
    const onStorage = (e: StorageEvent) => {
        if (e.key !== THEME_KEY) return;
        applyMode(e.newValue === 'light' ? 'light' : 'dark');
        cb();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGE_EVENT, cb);
    return () => {
        window.removeEventListener('storage', onStorage);
        window.removeEventListener(CHANGE_EVENT, cb);
    };
}

/** Sun / moon button in the header: switches between dark (default) and light. */
export default function ThemeToggle() {
    const mode = useSyncExternalStore<Mode>(subscribe, readMode, () => 'dark');
    const next: Mode = mode === 'dark' ? 'light' : 'dark';

    const toggle = () => {
        applyMode(next);
        window.dispatchEvent(new Event(CHANGE_EVENT));
        try {
            if (next === 'light') localStorage.setItem(THEME_KEY, 'light');
            else localStorage.removeItem(THEME_KEY);
        } catch {
            // storage blocked: the mode still applies for this visit
        }
    };

    return (
        <button
            type="button"
            onClick={toggle}
            aria-label={`Switch to ${next} mode`}
            title={`Switch to ${next} mode`}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
            {mode === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
    );
}
