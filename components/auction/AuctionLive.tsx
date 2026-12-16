'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import stadium from '@/public/images/stadium_image.png';
import { ArrowRight, CalendarDays, ExternalLink, ImageDown, MessageCircle, Radio, Shirt, Users, Volume2, VolumeX } from 'lucide-react';
import { useResultSounds, useSoundPref } from '@/lib/auctionSound';
import dynamic from 'next/dynamic';
import { Button } from '@/components/ui/button';
import { AUCTION_2027_AT } from '@/lib/teams';
import { formatLakhs, type LiveResult } from '@/lib/auction';
import { countdown, useNow } from '@/components/retention';
import { firebaseConfigured } from '@/lib/firebase';
import { useAuction } from '@/lib/useAuction';
import { liveChatConfigured } from '@/lib/liveChat';
import ChatPanel from './ChatPanel';
import StreamEmbed from './StreamEmbed';
import AuctionStatsSection from '@/components/AuctionStatsSection';
import LiveChatPanel, { DOCK_PAD, LiveChatFab, type MobileDock } from './LiveChatPanel';
import { CurrentPlayer, LiveDot, ResultsList, TeamPurses } from './parts';
import { cn } from '@/lib/utils';

// Players tab code + its 50 KB list load only when a viewer opens the tab
const PlayersList = dynamic(() => import('./PlayersList'), { ssr: false });
// Squads tab (retained + bought) loads when opened
const SquadsView = dynamic(() => import('./SquadsView'), { ssr: false });
// Share-card popup (renderer + card fonts) loads on the first tap of a card button
const ViewerCard = dynamic(() => import('./ViewerCard'), { ssr: false });

function Countdown() {
    const now = useNow(1000);
    const c = now ? countdown(AUCTION_2027_AT, now) : null;
    const units = [
        { label: 'Days', value: c?.d ?? 0 },
        { label: 'Hours', value: c?.h ?? 0 },
        { label: 'Minutes', value: c?.m ?? 0 },
        { label: 'Seconds', value: c?.s ?? 0 },
    ];
    // Past the date but the admin has not started it yet: no row of zeros
    if (c?.done) {
        return (
            <div className="mx-auto w-full max-w-lg rounded-xl border border-border bg-card px-4 py-6 text-center">
                <p className="font-display text-3xl font-bold uppercase tracking-wide">Starting any moment</p>
                <p className="mt-1 text-sm text-muted-foreground">Stay on this page: the first player appears here by itself.</p>
            </div>
        );
    }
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
            {/* Dev-only hint: missing NEXT_PUBLIC_FIREBASE_* → no live board / chat */}
            {process.env.NODE_ENV === 'development' && (
                <p className="mt-8 max-w-md rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-left text-xs text-destructive">
                    Firebase env vars are missing in <code className="rounded bg-black/20 px-1">.env.local</code>. Add{' '}
                    <code className="rounded bg-black/20 px-1">NEXT_PUBLIC_FIREBASE_*</code>, restart{' '}
                    <code className="rounded bg-black/20 px-1">npm run dev</code>, then open chat on this page (not Home).
                </p>
            )}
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
type Tab = 'live' | 'players' | 'squads';

/**
 * Phones: how much of the bottom of the screen the on-screen keyboard covers (iOS Safari
 * keeps fixed elements behind the keyboard; Android uses interactive-widget instead and
 * reports 0 here). Used to lift the chat sheet so its input stays visible.
 */
function useKeyboardInset(active: boolean) {
    const [inset, setInset] = useState({ bottom: 0, height: 0 });
    useEffect(() => {
        const vv = window.visualViewport;
        if (!active || !vv) return;
        const update = () => setInset({ bottom: Math.max(0, window.innerHeight - vv.height - vv.offsetTop), height: vv.height });
        update();
        vv.addEventListener('resize', update);
        vv.addEventListener('scroll', update);
        return () => {
            vv.removeEventListener('resize', update);
            vv.removeEventListener('scroll', update);
        };
    }, [active]);
    return inset;
}

/** Sold / unsold / money spent so far, above the tabs. */
function Stats({ results }: { results: Record<string, LiveResult> }) {
    let sold = 0;
    let unsold = 0;
    let spent = 0;
    let top = 0;
    for (const r of Object.values(results)) {
        if (r.status === 'sold') {
            sold++;
            spent += r.price ?? 0;
            top = Math.max(top, r.price ?? 0);
        } else if (r.status === 'unsold') unsold++;
    }
    const items = [
        { label: 'Sold', value: String(sold), tone: 'text-success' },
        { label: 'Unsold', value: String(unsold), tone: 'text-destructive' },
        { label: 'Spent', value: formatLakhs(spent), tone: 'text-primary' },
        { label: 'Top buy', value: top ? formatLakhs(top) : '—', tone: 'text-foreground' },
    ];
    return (
        // 2 x 2 on phones: "₹864.96 Cr" does not fit a quarter of a phone screen
        <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-4">
            {items.map((s) => (
                <div key={s.label} className="min-w-0 bg-card px-3 py-2 sm:px-4 sm:py-3">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground sm:text-xs">{s.label}</p>
                    <p className={cn('whitespace-nowrap font-display text-2xl font-bold tabular-nums sm:text-3xl', s.tone)}>{s.value}</p>
                </div>
            ))}
        </div>
    );
}

function Board() {
    const hash = useSyncExternalStore(subscribeHash, readHash, () => '');
    const tab: Tab = hash === '#players' ? 'players' : hash === '#squads' ? 'squads' : 'live';
    const showTab = (t: Tab) => {
        // pushState: Back returns to the live board
        if (t !== 'live') history.pushState(null, '', `#${t}`);
        else history.replaceState(null, '', window.location.pathname + window.location.search);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        window.scrollTo({ top: 0 });
    };
    const [squadTeam, setSquadTeam] = useState('CSK');

    const { state, loaded, connected, error, trail } = useAuction();
    // Firebase chat: open by default on wide screens. Widget: closed → gold FAB (floating panel when open).
    const wide = useSyncExternalStore(subscribeWide, isWide, () => false);
    const [chatPref, setChatOpen] = useState<boolean | null>(null);
    const [dock, setDock] = useState<MobileDock>('half');

    const { current, meta, teams, results } = state;
    /** Admin “Embedded Chat (backup)” switch: off by default = Firebase ChatPanel. Without a token we stay on Firebase. */
    const useWidget = meta.widget === true && liveChatConfigured;
    const chatOpen = chatPref ?? (useWidget ? false : wide);
    const kb = useKeyboardInset(chatOpen && !wide);
    const [soundOn, setSoundOn] = useSoundPref();
    const [cardPid, setCardPid] = useState<string | null>(null);
    // a result reverted by the admin while its card is open: the popup just closes
    const cardResult = cardPid ? results[cardPid] : undefined;
    useResultSounds(results, loaded, soundOn);
    const started = meta.state !== 'pre' || Boolean(current) || Object.keys(results).length > 0;
    // after the hammer on the last player: the Live tab shows the final numbers, not the last lot
    const ended = meta.state === 'ended';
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
        <div className="relative">
        {/* Stadium backdrop behind the title and stats, fading into the page */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[300px] overflow-hidden sm:h-[340px] md:h-[380px]">
            <Image
                src={stadium}
                alt=""
                fill
                priority
                placeholder="blur"
                sizes="100vw"
                className="stadium-photo object-cover object-[75%_20%] opacity-60 md:object-[center_30%]"
            />
            <div className="photo-fade absolute inset-0 bg-linear-to-r from-background via-background/60 to-transparent" />
            <div className="photo-fade absolute inset-x-0 bottom-0 h-3/5 bg-linear-to-t from-background to-transparent" />
        </div>
        <div
            className="relative mx-auto max-w-[1500px] px-4 py-6 md:px-8 md:py-8"
            style={useWidget && chatOpen && !wide ? { paddingBottom: `calc(${DOCK_PAD[dock]} + 1rem)` } : undefined}
        >
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                <div>
                    <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.25em] text-muted-foreground">
                        <CalendarDays className="h-3.5 w-3.5" />
                        16 December 2026
                        <span className="opacity-50">·</span>
                        <span className="normal-case tracking-normal">Live bid by bid</span>
                    </p>
                    <h1 className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-display text-4xl font-bold uppercase tracking-wide md:text-6xl">
                        IPL 2027 Auction
                        {connected && meta.state === 'live' ? (
                            <span className="inline-flex -skew-x-6 items-center gap-1.5 rounded-md bg-destructive px-2.5 py-0.5 text-2xl text-white md:text-4xl">
                                <Radio className="h-5 w-5 md:h-7 md:w-7" />
                                Live
                            </span>
                        ) : (
                            <span className="text-primary">{ended ? 'Results' : 'Live'}</span>
                        )}
                    </h1>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {!(connected && meta.state === 'live') && <LiveDot on={false} label={statusLabel} />}
                    {meta.stream && (
                        <Button asChild size="sm" variant="destructive">
                            <a href={meta.stream} target="_blank" rel="noopener noreferrer">
                                <ExternalLink />
                                Watch the stream
                            </a>
                        </Button>
                    )}
                    <Button
                        size="sm"
                        variant="outline"
                        aria-pressed={soundOn}
                        onClick={() => setSoundOn(!soundOn)}
                        title={soundOn ? 'Sounds on: a gavel when a player is sold or unsold' : 'Sounds off'}
                    >
                        {soundOn ? <Volume2 /> : <VolumeX />}
                        {soundOn ? 'Sound on' : 'Sound off'}
                    </Button>
                    {/* Firebase chat: header button. Widget mode uses LiveChatFab instead. */}
                    {!chatOpen && !useWidget && (
                        <Button size="sm" variant="outline" onClick={() => setChatOpen(true)}>
                            <MessageCircle />
                            Chat
                        </Button>
                    )}
                </div>
            </div>

            {meta.msg && <div className="mt-4 break-words rounded-lg border border-primary/40 bg-primary/10 px-4 py-2.5 text-sm font-medium [overflow-wrap:anywhere]">{meta.msg}</div>}
            {error && !loaded && <p className="mt-4 text-sm text-destructive">Could not connect: {error}</p>}

            {started && !ended && <Stats results={results} />}

            {loaded && !started && (
                <div className="mt-6 space-y-3 text-center">
                    <p className="text-sm text-muted-foreground">The auction hasn&apos;t started yet. Keep this page open: it updates by itself.</p>
                    <Countdown />
                </div>
            )}

            {/* Firebase only: side column. Widget is a floating overlay (drag/resize) — not Firebase-like. */}
            <div className={!useWidget && chatOpen ? 'mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]' : 'mt-6'}>
                <div className="min-w-0 space-y-4">
                    <div role="tablist" className="flex gap-1 rounded-xl border border-border bg-card/80 p-1 backdrop-blur">
                        {(
                            [
                                ['live', 'Live', Radio],
                                ['players', 'All players', Users],
                                ['squads', 'Squads', Shirt],
                            ] as const
                        ).map(([t, label, Icon]) => (
                            <button
                                key={t}
                                role="tab"
                                aria-selected={tab === t}
                                onClick={() => showTab(t)}
                                className={cn(
                                    'flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2.5 text-sm font-semibold transition-colors sm:gap-2 sm:px-3',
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
                    ) : tab === 'squads' ? (
                        <SquadsView results={results} teams={teams} current={current} team={squadTeam} onTeam={setSquadTeam} />
                    ) : (
                        <>
                            {ended ? (
                                <AuctionStatsSection className="mt-0" link={false} />
                            ) : (
                                <>
                                    {(started || !loaded) && <CurrentPlayer c={current} trail={trail} />}
                                    <StreamEmbed url={meta.stream} />
                                </>
                            )}
                            <div className="flex items-center justify-between pt-1">
                                <h2 className="text-lg font-bold">Team purses</h2>
                                <button
                                    onClick={() => showTab('squads')}
                                    className="flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
                                >
                                    View squads
                                    <ArrowRight className="h-4 w-4" />
                                </button>
                            </div>
                            <TeamPurses
                                teams={teams}
                                current={current}
                                onPick={(code) => {
                                    setSquadTeam(code);
                                    showTab('squads');
                                }}
                            />
                            <ResultsList
                                results={results}
                                action={(pid, r) => (
                                    <button
                                        onClick={() => setCardPid(pid)}
                                        className="flex shrink-0 items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2 py-1 text-[11px] font-semibold text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
                                        aria-label={`Get ${r.name}'s share card`}
                                        title="Download or share this player's card"
                                    >
                                        <ImageDown className="h-3.5 w-3.5" />
                                        <span className="hidden sm:inline">Card</span>
                                    </button>
                                )}
                            />
                        </>
                    )}
                </div>
                {chatOpen && !useWidget && (
                    <ChatPanel
                        open={chatOpen}
                        chatOn={meta.chat === true}
                        slowS={meta.slow}
                        onClose={() => setChatOpen(false)}
                        // phones: a bottom sheet that stays above the keyboard and the home bar
                        style={
                            wide
                                ? undefined
                                : {
                                      bottom: `calc(${kb.bottom}px + env(safe-area-inset-bottom) + 0.5rem)`,
                                      height: kb.height ? `min(60dvh, ${Math.round(kb.height - 16)}px)` : undefined,
                                  }
                        }
                        className="fixed inset-x-2 bottom-2 z-40 h-[60dvh] shadow-2xl lg:sticky lg:inset-auto lg:top-20 lg:z-auto lg:h-[calc(100vh-6rem)] lg:shadow-none"
                    />
                )}
            </div>
            {/* Embedded Chat: floating overlay — desktop drag/resize, mobile peek→half→tall dock */}
            {useWidget && (
                <LiveChatPanel
                    open={chatOpen}
                    chatOn={meta.chat === true}
                    dock={dock}
                    onDockChange={setDock}
                    onClose={() => setChatOpen(false)}
                    style={
                        !wide && kb.bottom
                            ? {
                                  bottom: kb.bottom,
                                  maxHeight: kb.height
                                      ? `min(78dvh, ${Math.round(kb.height - 8)}px)`
                                      : undefined,
                              }
                            : undefined
                    }
                />
            )}
            {!chatOpen && useWidget && <LiveChatFab onClick={() => setChatOpen(true)} />}
            {cardResult && <ViewerCard result={cardResult} onClose={() => setCardPid(null)} />}
        </div>
        </div>
    );
}
