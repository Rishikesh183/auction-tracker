'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ExternalLink, MessageCircle, Radio, Users } from 'lucide-react';
import dynamic from 'next/dynamic';
import { Button } from '@/components/ui/button';
import { AUCTION_2027_AT } from '@/lib/teams';
import { countdown, useNow } from '@/components/retention';
import { firebaseConfigured } from '@/lib/firebase';
import { useAuction } from '@/lib/useAuction';
import ChatPanel from './ChatPanel';
import { CurrentPlayer, LiveDot, ResultsList, TeamPurses } from './parts';
import { cn } from '@/lib/utils';

// Players tab code + its 50 KB list load only when a viewer opens the tab
const PlayersList = dynamic(() => import('./PlayersList'), { ssr: false });

function Countdown() {
    const now = useNow(1000);
    const c = now ? countdown(AUCTION_2027_AT, now) : null;
    const units = [
        { label: 'Days', value: c?.d ?? 0 },
        { label: 'Hours', value: c?.h ?? 0 },
        { label: 'Minutes', value: c?.m ?? 0 },
        { label: 'Seconds', value: c?.s ?? 0 },
    ];
    return (
        <div className="mx-auto grid w-full max-w-lg grid-cols-4 gap-px overflow-hidden rounded-xl border border-border bg-border">
            {units.map((u) => (
                <div key={u.label} className="bg-card py-5 text-center">
                    <div className="font-display text-4xl font-bold tabular-nums md:text-5xl">{now ? String(u.value).padStart(2, '0') : '--'}</div>
                    <div className="mt-1 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">{u.label}</div>
                </div>
            ))}
        </div>
    );
}

function ComingSoon() {
    return (
        <div className="mx-auto flex min-h-[70vh] max-w-3xl flex-col items-center justify-center px-4 py-16 text-center">
            <span className="rounded bg-primary/15 px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-primary">Coming soon</span>
            <h1 className="mt-4 font-display text-5xl font-bold uppercase leading-none tracking-wide md:text-7xl">IPL 2027 Auction</h1>
            <p className="mt-3 mb-10 text-muted-foreground">16 December 2026 · every bid, live</p>
            <Countdown />
            <p className="mt-10 text-sm text-muted-foreground">Meanwhile, see who each team kept and who is heading to the auction.</p>
            <div className="mt-4 flex gap-3">
                <Button asChild>
                    <Link href="/retention">Retentions &amp; releases</Link>
                </Button>
                <Button asChild variant="outline">
                    <Link href="/2026">2026 results</Link>
                </Button>
            </div>
        </div>
    );
}

/**
 * Public live auction page. Fully client-side and static: no server render per
 * request, no ISR, no polling of Vercel. Everything live comes over one Firebase socket.
 */
export default function AuctionLive() {
    if (!firebaseConfigured) return <ComingSoon />;
    return <Board />;
}

const WIDE = '(min-width: 1024px)';
const isWide = () => window.matchMedia(WIDE).matches;
function subscribeWide(cb: () => void) {
    const mq = window.matchMedia(WIDE);
    mq.addEventListener('change', cb);
    return () => mq.removeEventListener('change', cb);
}

// Tab lives in the URL hash (#players) so the link can be shared
const subscribeHash = (cb: () => void) => {
    window.addEventListener('hashchange', cb);
    return () => window.removeEventListener('hashchange', cb);
};
const readHash = () => window.location.hash;

function Board() {
    const hash = useSyncExternalStore(subscribeHash, readHash, () => '');
    const tab: 'live' | 'players' = hash === '#players' ? 'players' : 'live';
    const showTab = (t: 'live' | 'players') => {
        // pushState: Back returns to the live board
        if (t === 'players') history.pushState(null, '', '#players');
        else history.replaceState(null, '', window.location.pathname + window.location.search);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
    };

    const { state, loaded, connected, error, trail } = useAuction();
    // Chat open by default on wide screens only (on phones it would cover the board)
    const wide = useSyncExternalStore(subscribeWide, isWide, () => false);
    const [chatPref, setChatOpen] = useState<boolean | null>(null);
    const chatOpen = chatPref ?? wide;

    const { current, meta, teams, results } = state;
    const started = meta.state !== 'pre' || Boolean(current) || Object.keys(results).length > 0;
    const statusLabel = !connected
        ? loaded
            ? 'Reconnecting…'
            : 'Connecting…'
        : meta.state === 'live'
          ? 'Live'
          : meta.state === 'break'
            ? 'On a break'
            : meta.state === 'ended'
              ? 'Auction over'
              : 'Starts soon';

    return (
        <div className="mx-auto max-w-[1500px] px-4 py-6 md:px-8 md:py-8">
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">16 December 2026</p>
                    <h1 className="font-display text-4xl font-bold uppercase tracking-wide md:text-6xl">
                        IPL 2027 Auction <span className="text-primary">Live</span>
                    </h1>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <LiveDot on={connected && meta.state === 'live'} label={statusLabel} />
                    {meta.stream && (
                        <Button asChild size="sm" variant="destructive">
                            <a href={meta.stream} target="_blank" rel="noopener noreferrer">
                                <ExternalLink />
                                Watch the stream
                            </a>
                        </Button>
                    )}
                    {!chatOpen && (
                        <Button size="sm" variant="outline" onClick={() => setChatOpen(true)}>
                            <MessageCircle />
                            Chat
                        </Button>
                    )}
                </div>
            </div>

            {meta.msg && <div className="mt-4 rounded-lg border border-primary/40 bg-primary/10 px-4 py-2.5 text-sm font-medium">{meta.msg}</div>}
            {error && !loaded && <p className="mt-4 text-sm text-destructive">Could not connect: {error}</p>}

            {loaded && !started && (
                <div className="mt-6 space-y-3 text-center">
                    <p className="text-sm text-muted-foreground">The auction hasn&apos;t started yet. Keep this page open: it updates by itself.</p>
                    <Countdown />
                </div>
            )}

            <div className={chatOpen ? 'mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]' : 'mt-6'}>
                <div className="min-w-0 space-y-4">
                    <div role="tablist" className="flex gap-1 rounded-lg border border-border bg-card p-1">
                        {(
                            [
                                ['live', 'Live', Radio],
                                ['players', 'All players', Users],
                            ] as const
                        ).map(([t, label, Icon]) => (
                            <button
                                key={t}
                                role="tab"
                                aria-selected={tab === t}
                                onClick={() => showTab(t)}
                                className={cn(
                                    'flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition-colors',
                                    tab === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                                )}
                            >
                                <Icon className="h-4 w-4" />
                                {label}
                            </button>
                        ))}
                    </div>
                    {tab === 'players' ? (
                        <PlayersList results={results} current={current} />
                    ) : (
                        <>
                            {(started || !loaded) && <CurrentPlayer c={current} trail={trail} />}
                            <TeamPurses teams={teams} active={current?.status === 'bidding' ? current.team : null} />
                            <ResultsList results={results} />
                        </>
                    )}
                </div>
                {chatOpen && (
                    <ChatPanel
                        open={chatOpen}
                        chatOn={meta.chat === true}
                        onClose={() => setChatOpen(false)}
                        className="fixed inset-x-2 bottom-2 z-40 h-[60vh] shadow-2xl lg:sticky lg:inset-auto lg:top-20 lg:z-auto lg:h-[calc(100vh-6rem)] lg:shadow-none"
                    />
                )}
            </div>
        </div>
    );
}
