'use client';

/**
 * Live group chat shell — psychology + stream UX:
 * - Belonging / FOMO: LIVE pulse, auction-room identity, peek teasers
 * - Low friction: one-tap expand, size presets, dismissible tip
 * - Agency: drag + resize + snap sizes; mobile peek→half→tall
 * - Outer chrome fully ours; iframe theme via Embedded Chat Custom CSS
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
    ChevronsDownUp,
    ChevronsUpDown,
    ExternalLink,
    GripVertical,
    MessageCircle,
    Minimize2,
    X,
} from 'lucide-react';
import {
    EMBEDDED_CHAT_SCRIPT,
    EMBEDDED_CHAT_TOKEN,
    LIVE_CHAT_WHATSAPP_INVITE,
    liveChatConfigured,
    stripEmbeddedChatLauncher,
} from '@/lib/liveChat';
import { cn } from '@/lib/utils';

const MOBILE_MQ = '(max-width: 1023px)';
const DOCK_KEY = 'cricmawa-chat-dock';
const FLOAT_KEY = 'cricmawa-chat-float';
const TIP_KEY = 'cricmawa-chat-tip-v1';

export type MobileDock = 'peek' | 'half' | 'tall';

export const DOCK_PAD: Record<MobileDock, string> = {
    peek: '4.25rem',
    half: '42dvh',
    tall: '70dvh',
};

const MIN_W = 300;
const MIN_H = 360;
const DEFAULT_W = 420;
const DEFAULT_H = 580;

/** Desktop snap sizes — agency without fiddling */
const SIZE_PRESETS = {
    s: { w: 340, h: 440 },
    m: { w: 420, h: 580 },
    l: { w: 480, h: 720 },
} as const;

type SizePreset = keyof typeof SIZE_PRESETS;
type FloatGeom = { x: number; y: number; w: number; h: number };
type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** Curiosity / social-proof lines for peek (Zeigarnik — unfinished room pulls you in) */
const PEEK_TEASERS = [
    'Fans are reacting to the last bid…',
    'Someone just called the next steal',
    'Room’s heating up — jump in',
    'Say your pick before the hammer',
    'Auction chatter is live right now',
];

function useIsMobile() {
    return useSyncExternalStore(
        (cb) => {
            const mq = window.matchMedia(MOBILE_MQ);
            mq.addEventListener('change', cb);
            return () => mq.removeEventListener('change', cb);
        },
        () => window.matchMedia(MOBILE_MQ).matches,
        () => true
    );
}

function usePrefersReducedMotion() {
    return useSyncExternalStore(
        (cb) => {
            const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
            mq.addEventListener('change', cb);
            return () => mq.removeEventListener('change', cb);
        },
        () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        () => false
    );
}

function usePeekTeaser(active: boolean) {
    const [i, setI] = useState(0);
    useEffect(() => {
        if (!active) return;
        const t = setInterval(() => setI((n) => (n + 1) % PEEK_TEASERS.length), 3800);
        return () => clearInterval(t);
    }, [active]);
    return PEEK_TEASERS[i];
}

function readDock(): MobileDock {
    try {
        const v = localStorage.getItem(DOCK_KEY);
        if (v === 'peek' || v === 'half' || v === 'tall') return v;
    } catch {
        /* ignore */
    }
    return 'half';
}

function defaultFloat(): FloatGeom {
    if (typeof window === 'undefined') return { x: 24, y: 96, w: DEFAULT_W, h: DEFAULT_H };
    const w = Math.min(DEFAULT_W, window.innerWidth - 32);
    const h = Math.min(DEFAULT_H, window.innerHeight - 48);
    return {
        x: Math.max(16, window.innerWidth - w - 24),
        y: Math.max(72, window.innerHeight - h - 24),
        w,
        h,
    };
}

function clampFloat(g: FloatGeom): FloatGeom {
    if (typeof window === 'undefined') return g;
    const maxW = Math.max(MIN_W, window.innerWidth - 16);
    const maxH = Math.max(MIN_H, window.innerHeight - 16);
    const w = Math.min(Math.max(g.w, MIN_W), maxW);
    const h = Math.min(Math.max(g.h, MIN_H), maxH);
    const x = Math.min(Math.max(g.x, 8), window.innerWidth - w - 8);
    const y = Math.min(Math.max(g.y, 8), window.innerHeight - h - 8);
    return { x, y, w, h };
}

function readFloat(): FloatGeom {
    try {
        const raw = localStorage.getItem(FLOAT_KEY);
        if (raw) {
            const p = JSON.parse(raw) as FloatGeom;
            if ([p.x, p.y, p.w, p.h].every((n) => typeof n === 'number' && Number.isFinite(n))) {
                return clampFloat(p);
            }
        }
    } catch {
        /* ignore */
    }
    return defaultFloat();
}

function loadEmbeddedScript(): Promise<void> {
    if (typeof window === 'undefined') return Promise.resolve();
    if (window.embeddedChat?.init) return Promise.resolve();
    const existing = document.querySelector<HTMLScriptElement>('script[data-embedded-chat]');
    if (existing) {
        return new Promise((resolve, reject) => {
            existing.addEventListener('load', () => resolve(), { once: true });
            existing.addEventListener('error', () => reject(new Error('Embedded Chat script failed')), { once: true });
            if (window.embeddedChat?.init) resolve();
        });
    }
    return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.async = true;
        s.src = EMBEDDED_CHAT_SCRIPT;
        s.dataset.embeddedChat = '1';
        s.onload = () => resolve();
        s.onerror = () => reject(new Error('Embedded Chat script failed'));
        document.head.appendChild(s);
    });
}

function LivePulse({ className }: { className?: string }) {
    return (
        <span className={cn('relative inline-flex h-2 w-2 shrink-0', className)} aria-hidden>
            <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/70 motion-reduce:animate-none" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
        </span>
    );
}

function ChatSkeleton() {
    return (
        <div
            className="flex h-full flex-col gap-3.5 bg-[#0c0d10] p-4"
            style={{
                backgroundImage:
                    'radial-gradient(ellipse 80% 50% at 50% -20%, rgba(242,179,61,0.08), transparent 55%)',
            }}
            aria-hidden
        >
            {[68, 52, 74, 44].map((w, i) => (
                <div
                    key={i}
                    className="flex gap-2.5 opacity-0 animate-[fade-in_400ms_ease-out_forwards] motion-reduce:opacity-100 motion-reduce:animate-none"
                    style={{ animationDelay: `${i * 70}ms` }}
                >
                    <div className="mt-0.5 h-7 w-7 shrink-0 animate-pulse rounded-md bg-white/[0.08]" />
                    <div className="min-w-0 flex-1 space-y-2">
                        <div className="h-2.5 animate-pulse rounded-sm bg-primary/25" style={{ width: `${w * 0.35}%` }} />
                        <div className="h-2.5 animate-pulse rounded-sm bg-white/[0.07]" style={{ width: `${w}%` }} />
                    </div>
                </div>
            ))}
            <p className="mt-auto text-center text-[11px] text-white/35">Opening the room…</p>
        </div>
    );
}

function SetupHint() {
    return (
        <div
            className="flex h-full flex-col items-center justify-center gap-3 bg-[#0c0d10] px-6 text-center"
            style={{
                backgroundImage:
                    'radial-gradient(ellipse 70% 45% at 50% 0%, rgba(242,179,61,0.1), transparent 60%)',
            }}
        >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/15 text-primary ring-1 ring-primary/25">
                <MessageCircle className="h-6 w-6" />
            </div>
            <p className="font-display text-base font-bold uppercase tracking-wide text-white">Connect the room</p>
            <p className="max-w-[16rem] text-xs leading-relaxed text-white/50">
                Add <code className="rounded bg-white/10 px-1 py-0.5 text-[10px] text-primary/90">NEXT_PUBLIC_EMBEDDED_CHAT_TOKEN</code> to{' '}
                <code className="rounded bg-white/10 px-1 py-0.5 text-[10px]">.env.local</code>, restart dev, then paste Custom CSS from{' '}
                <code className="rounded bg-white/10 px-1 py-0.5 text-[10px]">lib/embeddedChatTheme.css</code>.
            </p>
        </div>
    );
}

function EmbedBody({ open }: { open: boolean }) {
    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState(false);
    const inited = useRef(false);

    useEffect(() => {
        if (!liveChatConfigured || !open) return;
        let cancelled = false;

        const boot = (cb?: () => void) => {
            if (cancelled || inited.current || !EMBEDDED_CHAT_TOKEN) return;
            // Inline-only: skip their black circular FAB (otherwise it stacks on our gold Join button)
            window.embeddedChat?.init(
                EMBEDDED_CHAT_TOKEN,
                () => {
                    stripEmbeddedChatLauncher();
                    cb?.();
                },
                undefined,
                { not_main_chat: true, start_closed: true }
            );
            inited.current = true;
            stripEmbeddedChatLauncher();
            setReady(true);
        };

        (async () => {
            try {
                window.embeddedChatAsyncInit = () => boot();
                await loadEmbeddedScript();
                if (cancelled) return;
                if (window.embeddedChat?.init) boot();
                else setReady(true);
            } catch {
                if (!cancelled) setFailed(true);
            }
        })();

        return () => {
            cancelled = true;
            stripEmbeddedChatLauncher();
        };
    }, [open]);

    if (!liveChatConfigured) return <SetupHint />;
    if (failed) {
        return (
            <div className="flex h-full items-center justify-center bg-[#0c0d10] px-4 text-center text-sm text-white/55">
                Could not load chat. Check network + token, then refresh.
            </div>
        );
    }

    return (
        <div className="relative min-h-0 flex-1 bg-[#0c0d10]">
            {!ready && (
                <div className="absolute inset-0 z-10">
                    <ChatSkeleton />
                </div>
            )}
            <div
                className="embedded-chat h-full w-full [&_iframe]:h-full [&_iframe]:w-full [&_iframe]:border-0"
                style={{ height: '100%', width: '100%', minHeight: 0 }}
            />
        </div>
    );
}

function CoachTip({ onDismiss }: { onDismiss: () => void }) {
    return (
        <div
            className="absolute inset-x-3 top-3 z-30 flex items-start gap-2 rounded-lg border border-primary/30 bg-[#16140e]/95 px-3 py-2.5 shadow-lg backdrop-blur-sm animate-[fade-in_280ms_ease-out] motion-reduce:animate-none"
            role="status"
        >
            <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-primary">Make it yours</p>
                <p className="mt-0.5 text-[11px] leading-snug text-white/65">
                    Drag the header to park it over the board. Use S / M / L or pull any edge to resize.
                </p>
            </div>
            <button
                type="button"
                onClick={onDismiss}
                className="shrink-0 rounded-md px-2 py-1 text-[11px] font-bold text-primary hover:bg-primary/15"
                data-chat-no-drag
            >
                Got it
            </button>
        </div>
    );
}

function PanelChromeHeader({
    subtitle,
    onClose,
    drag,
    presets,
    activePreset,
    onPreset,
}: {
    subtitle: string;
    onClose?: () => void;
    drag?: boolean;
    presets?: boolean;
    activePreset?: SizePreset | null;
    onPreset?: (p: SizePreset) => void;
}) {
    return (
        <div className="relative shrink-0">
            {/* Broadcast gold rail — “this is live event chrome” */}
            <div
                className="h-[2px] w-full bg-gradient-to-r from-transparent via-primary to-transparent opacity-90"
                aria-hidden
            />
            <div
                className={cn(
                    'flex items-center gap-2 border-b border-white/[0.08] px-2.5 py-2.5',
                    drag && 'cursor-grab active:cursor-grabbing touch-none select-none'
                )}
                style={{
                    background:
                        'linear-gradient(180deg, rgba(242,179,61,0.07) 0%, rgba(18,18,20,0.98) 55%)',
                }}
            >
                {drag && <GripVertical className="h-4 w-4 shrink-0 text-white/30" aria-hidden />}
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-[0_0_0_1px_rgba(242,179,61,0.35)]">
                    <MessageCircle className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                        <span className="truncate font-display text-sm font-bold uppercase tracking-wide text-white">
                            Auction room
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                            <LivePulse />
                            Live
                        </span>
                    </div>
                    <p className="truncate text-[11px] text-white/50">{subtitle}</p>
                </div>
                {presets && onPreset && (
                    <div className="hidden items-center gap-0.5 rounded-lg bg-black/35 p-0.5 sm:flex" data-chat-no-drag>
                        {(['s', 'm', 'l'] as SizePreset[]).map((p) => (
                            <button
                                key={p}
                                type="button"
                                onClick={() => onPreset(p)}
                                className={cn(
                                    'min-w-[1.75rem] rounded-md px-1.5 py-1 text-[10px] font-bold uppercase transition',
                                    activePreset === p
                                        ? 'bg-primary text-primary-foreground'
                                        : 'text-white/45 hover:bg-white/10 hover:text-white'
                                )}
                                aria-label={`Size ${p}`}
                            >
                                {p}
                            </button>
                        ))}
                    </div>
                )}
                {onClose && (
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-2 text-white/50 transition hover:bg-white/10 hover:text-white"
                        aria-label="Close chat"
                        data-chat-no-drag
                    >
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>
        </div>
    );
}

function PanelFooter() {
    return (
        <div
            className="flex shrink-0 items-center justify-between gap-2 border-t border-white/[0.08] px-3 py-2"
            style={{
                paddingBottom: 'max(0.4rem, env(safe-area-inset-bottom))',
                background: 'linear-gradient(0deg, rgba(242,179,61,0.05), transparent)',
            }}
        >
            <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-white/45">
                <LivePulse />
                Call the next steal · fans see it live
            </span>
            {LIVE_CHAT_WHATSAPP_INVITE && (
                <a
                    href={LIVE_CHAT_WHATSAPP_INVITE}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary/90 transition hover:text-primary"
                >
                    WhatsApp
                    <ExternalLink className="h-3 w-3" />
                </a>
            )}
        </div>
    );
}

const RESIZE_HANDLES: { edge: ResizeEdge; className: string }[] = [
    { edge: 'n', className: 'left-3 right-3 top-0 h-1.5 cursor-n-resize' },
    { edge: 's', className: 'bottom-0 left-3 right-3 h-1.5 cursor-s-resize' },
    { edge: 'e', className: 'right-0 top-3 bottom-3 w-1.5 cursor-e-resize' },
    { edge: 'w', className: 'left-0 top-3 bottom-3 w-1.5 cursor-w-resize' },
    { edge: 'ne', className: 'right-0 top-0 h-3.5 w-3.5 cursor-ne-resize' },
    { edge: 'nw', className: 'left-0 top-0 h-3.5 w-3.5 cursor-nw-resize' },
    { edge: 'se', className: 'bottom-0 right-0 h-3.5 w-3.5 cursor-se-resize' },
    { edge: 'sw', className: 'bottom-0 left-0 h-3.5 w-3.5 cursor-sw-resize' },
];

export default function LiveChatPanel({
    open,
    onClose,
    dock = 'half',
    onDockChange,
    /** sidebar = sticky column next to the board (matches Firebase ChatPanel layout) */
    variant = 'overlay',
    /** When false, show a closed overlay (admin turned chat off) */
    chatOn = true,
    className,
    style,
}: {
    open: boolean;
    onClose?: () => void;
    dock?: MobileDock;
    onDockChange?: (d: MobileDock) => void;
    variant?: 'overlay' | 'sidebar';
    chatOn?: boolean;
    className?: string;
    style?: React.CSSProperties;
}) {
    const mobile = useIsMobile();
    const reduceMotion = usePrefersReducedMotion();
    const [keepAlive, setKeepAlive] = useState(open);
    const [geom, setGeom] = useState<FloatGeom>(() => defaultFloat());
    const [showTip, setShowTip] = useState(false);
    const [activePreset, setActivePreset] = useState<SizePreset | null>('m');
    const geomRef = useRef(geom);
    const dragRef = useRef<{
        kind: 'move' | 'resize';
        edge?: ResizeEdge;
        startX: number;
        startY: number;
        orig: FloatGeom;
    } | null>(null);
    const dockDrag = useRef<{ startY: number; startDock: MobileDock } | null>(null);
    const seeded = useRef(false);
    const peekTeaser = usePeekTeaser(mobile && open && dock === 'peek');
    const sidebarDesktop = variant === 'sidebar' && !mobile;

    useEffect(() => {
        geomRef.current = geom;
    }, [geom]);

    useEffect(() => {
        if (mobile) return;
        setGeom(readFloat());
        try {
            if (!localStorage.getItem(TIP_KEY)) setShowTip(true);
        } catch {
            setShowTip(true);
        }
    }, [mobile]);

    useEffect(() => {
        if (open) {
            setKeepAlive(true);
            return;
        }
        const t = setTimeout(() => setKeepAlive(false), 90_000);
        return () => clearTimeout(t);
    }, [open]);

    useEffect(() => {
        if (!mobile || !onDockChange || seeded.current) return;
        seeded.current = true;
        onDockChange(readDock());
    }, [mobile, onDockChange]);

    const persistFloat = useCallback((g: FloatGeom) => {
        const next = clampFloat(g);
        setGeom(next);
        setActivePreset(null);
        try {
            localStorage.setItem(FLOAT_KEY, JSON.stringify(next));
        } catch {
            /* ignore */
        }
    }, []);

    const applyPreset = useCallback(
        (p: SizePreset) => {
            const { w, h } = SIZE_PRESETS[p];
            const cur = geomRef.current;
            const next = clampFloat({
                x: cur.x + cur.w - w,
                y: cur.y + cur.h - h,
                w,
                h,
            });
            setGeom(next);
            setActivePreset(p);
            try {
                localStorage.setItem(FLOAT_KEY, JSON.stringify(next));
            } catch {
                /* ignore */
            }
        },
        []
    );

    const dismissTip = () => {
        setShowTip(false);
        try {
            localStorage.setItem(TIP_KEY, '1');
        } catch {
            /* ignore */
        }
    };

    useEffect(() => {
        const onMove = (e: PointerEvent) => {
            const d = dragRef.current;
            if (!d) return;
            const dx = e.clientX - d.startX;
            const dy = e.clientY - d.startY;
            const o = d.orig;

            if (d.kind === 'move') {
                persistFloat({ ...o, x: o.x + dx, y: o.y + dy });
                return;
            }

            let { x, y, w, h } = o;
            const edge = d.edge!;
            if (edge.includes('e')) w = o.w + dx;
            if (edge.includes('w')) {
                w = o.w - dx;
                x = o.x + dx;
            }
            if (edge.includes('s')) h = o.h + dy;
            if (edge.includes('n')) {
                h = o.h - dy;
                y = o.y + dy;
            }
            persistFloat({ x, y, w, h });
        };
        const onUp = () => {
            dragRef.current = null;
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        return () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
    }, [persistFloat]);

    useEffect(() => {
        if (mobile) return;
        const onResize = () => setGeom((g) => clampFloat(g));
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, [mobile]);

    const startMove = (e: React.PointerEvent) => {
        if ((e.target as HTMLElement).closest('[data-chat-no-drag]')) return;
        e.preventDefault();
        dragRef.current = {
            kind: 'move',
            startX: e.clientX,
            startY: e.clientY,
            orig: geomRef.current,
        };
    };

    const startResize = (edge: ResizeEdge) => (e: React.PointerEvent) => {
        e.preventDefault();
        e.stopPropagation();
        dragRef.current = {
            kind: 'resize',
            edge,
            startX: e.clientX,
            startY: e.clientY,
            orig: geomRef.current,
        };
    };

    const setDock = (d: MobileDock) => {
        onDockChange?.(d);
        try {
            localStorage.setItem(DOCK_KEY, d);
        } catch {
            /* ignore */
        }
    };

    const cycleDock = () => {
        const order: MobileDock[] = ['peek', 'half', 'tall'];
        setDock(order[(order.indexOf(dock) + 1) % order.length]);
    };

    if (!open && !keepAlive) return null;

    const shellMotion = reduceMotion
        ? undefined
        : ({
              transition:
                  'height 320ms cubic-bezier(0.22,1,0.36,1), transform 320ms cubic-bezier(0.22,1,0.36,1), opacity 200ms ease',
          } as React.CSSProperties);

    const closedOverlay = !chatOn ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0c0d10]/92 px-4 text-center backdrop-blur-[2px]">
            <div>
                <p className="font-display text-sm font-bold uppercase tracking-wide text-white">Chat closed</p>
                <p className="mt-1 text-xs text-white/50">Admins paused the room. Check back soon.</p>
            </div>
        </div>
    ) : null;

    // ── Sidebar (desktop column — same slot as Firebase ChatPanel) ───
    if (sidebarDesktop) {
        return (
            <aside
                role="complementary"
                aria-label="Auction live chat"
                className={cn(
                    'relative flex h-full min-h-[480px] flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0c0d10]',
                    className
                )}
                style={style}
            >
                <PanelChromeHeader
                    subtitle={chatOn ? 'Embedded Chat · fans in the room' : 'Paused by admin'}
                    onClose={onClose}
                />
                <div className="relative min-h-0 flex-1">
                    <EmbedBody open={open || keepAlive} />
                    {closedOverlay}
                </div>
                <PanelFooter />
            </aside>
        );
    }

    // ── Mobile dock ──────────────────────────────────────────────────
    if (mobile) {
        const height = dock === 'peek' ? '4.25rem' : dock === 'half' ? '42dvh' : '70dvh';

        return (
            <aside
                role="dialog"
                aria-label="Auction live chat"
                aria-hidden={!open}
                className={cn(
                    'fixed inset-x-0 bottom-0 z-40 flex flex-col overflow-hidden border border-white/10 border-b-0',
                    'rounded-t-2xl',
                    open ? 'translate-y-0' : 'pointer-events-none translate-y-full'
                )}
                style={{
                    height,
                    // Leave room for home indicator; parent can pass bottom for keyboard lift
                    maxHeight: 'min(78dvh, calc(100dvh - env(safe-area-inset-top) - 3rem))',
                    paddingBottom: 'env(safe-area-inset-bottom)',
                    background: '#0c0d10',
                    boxShadow: '0 -12px 40px rgba(0,0,0,0.5), 0 -1px 0 rgba(242,179,61,0.25)',
                    ...shellMotion,
                    ...style,
                }}
            >
                <div
                    className="flex shrink-0 touch-none flex-col items-center pt-2"
                    style={{ background: 'linear-gradient(180deg, rgba(242,179,61,0.08), transparent)' }}
                    onPointerDown={(e) => {
                        dockDrag.current = { startY: e.clientY, startDock: dock };
                    }}
                    onPointerUp={(e) => {
                        const d = dockDrag.current;
                        dockDrag.current = null;
                        if (!d) return;
                        const dy = e.clientY - d.startY;
                        if (Math.abs(dy) < 28) return;
                        if (dy < 0) {
                            if (d.startDock === 'peek') setDock('half');
                            else if (d.startDock === 'half') setDock('tall');
                        } else if (d.startDock === 'tall') setDock('half');
                        else if (d.startDock === 'half') setDock('peek');
                        else onClose?.();
                    }}
                    onPointerCancel={() => {
                        dockDrag.current = null;
                    }}
                >
                    <div className="h-1 w-11 rounded-full bg-white/35" />
                </div>

                <div className="flex shrink-0 items-center gap-1 border-b border-white/[0.08] px-2 py-2">
                    <button
                        type="button"
                        onClick={cycleDock}
                        className="rounded-lg p-2 text-white/50 hover:bg-white/10 hover:text-white"
                        aria-label={dock === 'tall' ? 'Shrink chat' : 'Expand chat'}
                    >
                        {dock === 'tall' ? <ChevronsDownUp className="h-4 w-4" /> : <ChevronsUpDown className="h-4 w-4" />}
                    </button>
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                        <MessageCircle className="h-3.5 w-3.5" />
                    </div>
                    <button
                        type="button"
                        className="min-w-0 flex-1 text-left"
                        onClick={() => dock === 'peek' && setDock('half')}
                    >
                        <span className="flex items-center gap-1.5">
                            <span className="truncate font-display text-sm font-bold uppercase tracking-wide text-white">
                                Auction room
                            </span>
                            <LivePulse />
                        </span>
                        <span
                            key={dock === 'peek' ? peekTeaser : dock}
                            className="block truncate text-[10px] text-white/45 animate-[fade-in_300ms_ease-out] motion-reduce:animate-none"
                        >
                            {dock === 'peek'
                                ? peekTeaser
                                : dock === 'half'
                                  ? 'Swipe up for more · bids stay visible'
                                  : 'Full room · swipe down to shrink'}
                        </span>
                    </button>
                    {dock !== 'peek' && (
                        <button
                            type="button"
                            onClick={() => setDock('peek')}
                            className="rounded-lg p-2 text-white/45 hover:bg-white/10 hover:text-white"
                            aria-label="Minimize chat"
                        >
                            <Minimize2 className="h-4 w-4" />
                        </button>
                    )}
                    {onClose && (
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-lg p-2 text-white/50 hover:bg-white/10 hover:text-white"
                            aria-label="Close chat"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </div>

                {/* Keep embed mounted under peek so re-open is instant */}
                <div className={cn('relative flex min-h-0 flex-1 flex-col', dock === 'peek' && 'invisible h-0 overflow-hidden')}>
                    <EmbedBody open={open || keepAlive} />
                    {closedOverlay}
                    <PanelFooter />
                </div>
            </aside>
        );
    }

    // ── Desktop floating panel ───────────────────────────────────────
    return (
        <aside
            role="dialog"
            aria-label="Auction live chat"
            aria-hidden={!open}
            className={cn(
                'fixed z-40 flex flex-col overflow-hidden rounded-xl border border-white/10',
                open ? 'opacity-100 scale-100' : 'pointer-events-none opacity-0 scale-[0.98]',
                !reduceMotion && 'origin-bottom-right'
            )}
            style={{
                left: geom.x,
                top: geom.y,
                width: geom.w,
                height: geom.h,
                background: '#0c0d10',
                boxShadow:
                    '0 24px 64px rgba(0,0,0,0.55), 0 0 0 1px rgba(242,179,61,0.12), 0 0 40px rgba(242,179,61,0.06)',
                transition: reduceMotion ? undefined : 'opacity 200ms ease, transform 280ms cubic-bezier(0.22,1,0.36,1)',
            }}
        >
            <div onPointerDown={startMove} className="relative">
                <PanelChromeHeader
                    subtitle="Drag to park · S/M/L to snap · edges to fine-tune"
                    onClose={onClose}
                    drag
                    presets
                    activePreset={activePreset}
                    onPreset={applyPreset}
                />
                {showTip && open && <CoachTip onDismiss={dismissTip} />}
            </div>
            <EmbedBody open={open || keepAlive} />
            <PanelFooter />

            {RESIZE_HANDLES.map(({ edge, className }) => (
                <div
                    key={edge}
                    role="separator"
                    aria-orientation={edge === 'n' || edge === 's' ? 'horizontal' : 'vertical'}
                    aria-label={`Resize ${edge}`}
                    className={cn('absolute z-20', className)}
                    onPointerDown={startResize(edge)}
                />
            ))}
            <div
                className="pointer-events-none absolute bottom-1.5 right-1.5 h-2.5 w-2.5 rounded-[2px] border-b-2 border-r-2 border-primary/45"
                aria-hidden
            />
        </aside>
    );
}

export function LiveChatFab({ onClick }: { onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={cn(
                'group fixed z-40 flex items-center gap-2.5 overflow-hidden',
                'rounded-xl px-4 py-3.5 text-sm font-bold text-primary-foreground',
                'transition duration-200 hover:brightness-110 active:scale-[0.98]',
                'right-4 bottom-[max(1rem,env(safe-area-inset-bottom))]',
                'lg:bottom-6 lg:right-6'
            )}
            style={{
                background: 'linear-gradient(135deg, #f2b33d 0%, #e09a22 100%)',
                boxShadow: '0 12px 32px rgba(242,179,61,0.32), 0 0 0 1px rgba(242,179,61,0.4)',
            }}
            aria-label="Open auction chat room"
        >
            <span className="relative flex h-5 w-5 items-center justify-center">
                <MessageCircle className="h-4 w-4" />
                <span className="absolute -right-1 -top-1">
                    <LivePulse />
                </span>
            </span>
            <span className="flex flex-col items-start leading-none">
                <span className="font-display text-[11px] uppercase tracking-[0.14em] opacity-80">Live</span>
                <span className="text-sm">Join the room</span>
            </span>
        </button>
    );
}
