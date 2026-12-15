'use client';

import { useId, useRef, useSyncExternalStore } from 'react';
import { Check, Palette } from 'lucide-react';
import { cn } from '@/lib/utils';
import { applyTheme, DEFAULT_THEME, isThemeId, THEME_KEY, THEMES, type ThemeId } from '@/lib/theme';

// <html data-theme> is the source of truth (set pre-paint, by choose(), or by
// another tab via the storage event).
const CHANGE_EVENT = 'cm-theme-change';

function subscribe(cb: () => void) {
    const onStorage = (e: StorageEvent) => {
        if (e.key !== THEME_KEY) return;
        applyTheme(isThemeId(e.newValue) ? e.newValue : DEFAULT_THEME);
        cb();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(CHANGE_EVENT, cb);
    return () => {
        window.removeEventListener('storage', onStorage);
        window.removeEventListener(CHANGE_EVENT, cb);
    };
}

function getSnapshot(): ThemeId {
    const t = document.documentElement.getAttribute('data-theme');
    return isThemeId(t) ? t : DEFAULT_THEME;
}

export default function ThemePicker() {
    const panelId = useId();
    const panelRef = useRef<HTMLDivElement>(null);
    const theme = useSyncExternalStore(subscribe, getSnapshot, () => DEFAULT_THEME);

    const choose = (id: ThemeId) => {
        applyTheme(id);
        window.dispatchEvent(new Event(CHANGE_EVENT));
        try {
            if (id === DEFAULT_THEME) localStorage.removeItem(THEME_KEY);
            else localStorage.setItem(THEME_KEY, id);
        } catch {
            // storage blocked: theme still applies for this visit
        }
        panelRef.current?.hidePopover?.();
    };

    return (
        <>
            <button
                type="button"
                popoverTarget={panelId}
                aria-label="Change colour theme"
                title="Theme"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
                <Palette className="h-4 w-4" />
            </button>
            <div
                ref={panelRef}
                id={panelId}
                popover="auto"
                aria-label="Colour theme"
                className="theme-panel w-40 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-xl"
            >
                {THEMES.map((t) => {
                    const active = t.id === theme;
                    return (
                        <button
                            key={t.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => choose(t.id)}
                            className={cn(
                                'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted',
                                active ? 'text-foreground' : 'text-muted-foreground'
                            )}
                        >
                            <span
                                aria-hidden
                                className="h-4 w-4 shrink-0 rounded-full ring-1 ring-foreground/20"
                                style={{ background: t.swatch }}
                            />
                            <span className="flex-1">{t.label}</span>
                            {active && <Check className="h-4 w-4 text-primary" />}
                        </button>
                    );
                })}
            </div>
        </>
    );
}
