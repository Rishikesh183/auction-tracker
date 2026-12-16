'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { toast, Toaster } from 'sonner';
import { Ban, Gavel, ImageDown, ListChecks, Pencil, RotateCcw, SkipForward, SlidersHorizontal, Trash2, Undo2, Users, WifiOff } from 'lucide-react';
import AdminGate, { type AdminCtx } from '@/components/AdminGate';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TeamChip } from '@/components/retention';
import ChatPanel from '@/components/auction/ChatPanel';
import ResultCardPanel from '@/components/auction/ResultCardPanel';
import PlayerPicker, { type NextPick } from '@/components/auction/PlayerPicker';
import PlayerAvatar, { photoKeyForName } from '@/components/PlayerAvatar';
import { LiveDot, OverseasTag, ResultsList, roleLabel } from '@/components/auction/parts';
import { useAuction, type BidStep } from '@/lib/useAuction';
import { useSquads } from '@/lib/useSquads';
import { firebaseConfigured } from '@/lib/firebase';
import {
    CHAT_PRUNE_MS,
    CHAT_SLOW_OPTIONS,
    crToLakhs,
    formatLakhs,
    heldBid,
    livePurse,
    nextBid,
    playerId,
    type LiveCurrent,
    type LiveMeta,
    type LiveResult,
    type LiveTeam,
    type ShowState,
} from '@/lib/auction';
import {
    banUser,
    clearChat,
    clearCurrent,
    deleteChat,
    editSale,
    markSold,
    markUnsold,
    pruneChat,
    resetAuction,
    revertResult,
    seedTeams,
    setBid,
    setMeta,
    signInAdmin,
} from '@/lib/auctionAdmin';
import poolData from '@/lib/auction-pool-2027.json';
import type { AuctionPool } from '@/lib/auctionPool';
import { OVERSEAS_LIMIT, SQUAD_LIMIT, TEAMS, getTeam } from '@/lib/teams';
import { cn } from '@/lib/utils';

const fieldLabel = 'mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted-foreground';

export default function AdminAuction2027Page() {
    return <AdminGate>{(ctx) => <Console ctx={ctx} />}</AdminGate>;
}

/** Run an admin write with a toast on failure. Returns true on success. */
async function run(label: string, fn: () => Promise<unknown>): Promise<boolean> {
    try {
        await fn();
        return true;
    } catch (e) {
        toast.error(`${label}: ${(e as Error).message}`);
        return false;
    }
}

type MobileTab = 'bid' | 'players' | 'results' | 'more';
type DeskTab = 'show' | 'teams' | 'chat' | 'reset';

function Console({ ctx }: { ctx: AdminCtx }) {
    const [fbState, setFbState] = useState<'signing-in' | 'ready' | 'error'>(firebaseConfigured ? 'signing-in' : 'error');
    const [fbError, setFbError] = useState<string | null>(firebaseConfigured ? null : 'NEXT_PUBLIC_FIREBASE_* env vars are not set');
    // ctx is a new object every render: keep it in a ref so sign-in runs once
    const ctxRef = useRef(ctx);
    useEffect(() => {
        ctxRef.current = ctx;
    });
    // Retention data: player suggestions + seeding purses (read once from Supabase)
    const squads = useSquads({ fresh: true });

    useEffect(() => {
        if (!firebaseConfigured) return;
        signInAdmin()
            .then(() => setFbState('ready'))
            .catch((e: Error & { status?: number }) => {
                if (e.status === 401) ctxRef.current.recheck();
                setFbState('error');
                setFbError(e.message);
            });
    }, []);

    const { state, connected, loaded, trail } = useAuction({ enabled: fbState === 'ready', stayOnline: true });
    const { current, meta, teams, results } = state;
    // Share card shown for this result (opens after Sold/Unsold, or from the results list)
    const [cardPid, setCardPid] = useState<string | null>(null);
    const cardResult = cardPid ? results[cardPid] : undefined;
    const [editPid, setEditPid] = useState<string | null>(null);
    const editResult = editPid ? results[editPid] : undefined;
    // "Next in list" from the player picker, for the Next button on the bid desk
    const [next, setNext] = useState<NextPick | null>(null);
    // Phone: one section at a time. Desktop: the desk is always on screen, these pick the side panel.
    const [tab, setTab] = useState<MobileTab>('bid');
    const [deskTab, setDeskTab] = useState<DeskTab>('show');

    // A new player on the block: phones jump back to the bid desk
    const pid = current?.pid;
    const [seenPid, setSeenPid] = useState(pid);
    if (seenPid !== pid) {
        setSeenPid(pid);
        if (pid) setTab('bid');
    }

    // Hammer down (from ANY admin's device): open the share card + caption here too.
    // Before, only the device that pressed Sold/Unsold got it.
    const hammer = current && current.status !== 'bidding' ? `${current.pid}:${current.status}:${current.team ?? ''}:${current.bid}` : null;
    const [seenHammer, setSeenHammer] = useState(hammer);
    if (seenHammer !== hammer) {
        setSeenHammer(hammer);
        if (hammer && current) setCardPid(current.pid);
    }

    // Keep chat at the newest CHAT_WINDOW messages while this console is open
    useEffect(() => {
        if (fbState !== 'ready') return;
        const tick = () =>
            pruneChat()
                .then((n) => n > 0 && console.info(`chat: pruned ${n} old messages`))
                .catch((e) => console.warn('chat prune failed', e));
        const first = setTimeout(tick, 5_000);
        const t = setInterval(tick, CHAT_PRUNE_MS);
        return () => {
            clearTimeout(first);
            clearInterval(t);
        };
    }, [fbState]);

    const soldCount = Object.values(results).filter((r) => r.status === 'sold').length;
    const unsoldCount = Object.values(results).length - soldCount;

    return (
        <div className="mx-auto max-w-[1600px] px-3 pb-32 pt-4 md:px-6 lg:pb-10">
            <Toaster position="top-center" theme="dark" />
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="flex items-baseline gap-3">
                    <h1 className="font-display text-2xl font-bold uppercase tracking-wide md:text-3xl">Auction console</h1>
                    <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline">
                        {soldCount} sold · {unsoldCount} unsold
                    </span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                    <LiveDot on={connected} label={connected ? 'Connected' : fbState === 'error' ? 'Not connected' : 'Connecting…'} />
                    <Button asChild variant="ghost" size="sm">
                        <Link href="/auction-2027" target="_blank">
                            Viewer
                        </Link>
                    </Button>
                    <Button asChild variant="ghost" size="sm">
                        <Link href="/admin/retention">Retention</Link>
                    </Button>
                    <Button asChild variant="ghost" size="sm">
                        <Link href="/admin/photos">Photos</Link>
                    </Button>
                    <Button onClick={() => ctx.logout()} variant="ghost" size="sm">
                        Log out
                    </Button>
                    {ctx.userMenu}
                </div>
            </div>

            {fbState === 'error' && (
                <div className="mt-4 rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm">Could not sign in to Firebase: {fbError}</div>
            )}

            {fbState === 'ready' && loaded && !connected && (
                <div className="sticky top-16 z-30 mt-4 flex items-center gap-2 rounded-lg border border-destructive/60 bg-destructive/15 p-3 text-sm font-medium">
                    <WifiOff className="h-4 w-4 text-destructive" />
                    Offline. Clicks are queued and sent when the connection returns; viewers are not seeing them yet.
                </div>
            )}

            {fbState === 'ready' && (
                <>
                    {/* Phone tabs (desktop shows everything at once) */}
                    <nav
                        aria-label="Console sections"
                        className="sticky top-14 z-30 -mx-3 mt-3 grid grid-cols-4 gap-1 border-b border-border bg-background/95 px-3 py-2 backdrop-blur lg:hidden"
                    >
                        {(
                            [
                                ['bid', 'Bid', Gavel],
                                ['players', 'Players', Users],
                                ['results', `Results ${soldCount + unsoldCount}`, ListChecks],
                                ['more', 'More', SlidersHorizontal],
                            ] as const
                        ).map(([v, label, Icon]) => (
                            <button
                                key={v}
                                aria-current={tab === v ? 'page' : undefined}
                                onClick={() => setTab(v)}
                                className={cn(
                                    'flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors',
                                    tab === v ? 'bg-primary text-primary-foreground' : 'bg-muted/50 text-muted-foreground'
                                )}
                            >
                                <Icon className="h-3.5 w-3.5" />
                                {label}
                            </button>
                        ))}
                    </nav>

                    <div className="mt-3 lg:mt-5 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(360px,420px)] lg:items-start lg:gap-5">
                        <div className="min-w-0 space-y-4">
                            {/* The desk: who is up, what the next bid is, the ten teams, Sold */}
                            <div className={cn('space-y-3', tab !== 'bid' && 'max-lg:hidden')}>
                                {current ? (
                                    <>
                                        <BlockStrip c={current} trail={trail} />
                                        <BidPanel key={current.pid} state={state} onResult={setCardPid} next={next} />
                                    </>
                                ) : (
                                    <EmptyDesk next={next} onBrowse={() => setTab('players')} />
                                )}
                                {cardPid && cardResult && (
                                    <ResultCardPanel
                                        // remount (fresh render) when the result itself changes
                                        key={`${cardPid}-${cardResult.status}-${cardResult.team ?? ''}-${cardResult.price ?? ''}`}
                                        data={cardData(cardResult)}
                                        onClose={() => setCardPid(null)}
                                    />
                                )}
                            </div>
                            <div className={cn(tab !== 'results' && 'max-lg:hidden')}>
                                <ResultsList
                                    results={results}
                                    action={(pid, r) => (
                                        <>
                                            <Button size="icon" variant="ghost" className="h-8 w-8" title="Share card" onClick={() => setCardPid(pid)}>
                                                <ImageDown />
                                            </Button>
                                            {r.status === 'sold' && (
                                                <Button size="icon" variant="ghost" className="h-8 w-8" title="Correct this sale (team / price)" onClick={() => setEditPid(pid)}>
                                                    <Pencil />
                                                </Button>
                                            )}
                                            <Button
                                                size="icon"
                                                variant="ghost"
                                                className="h-8 w-8"
                                                title="Undo this result"
                                                onClick={() =>
                                                    confirm(
                                                        `Undo ${r.name} (${r.status === 'sold' ? `sold to ${r.team} for ${formatLakhs(r.price)}` : 'unsold'})?` +
                                                            (r.status === 'sold' ? ' The money goes back to the team.' : '')
                                                    ) && run('Undo result', () => revertResult(pid, r, current))
                                                }
                                            >
                                                <RotateCcw />
                                            </Button>
                                        </>
                                    )}
                                />
                            </div>
                        </div>

                        <aside className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:pb-2">
                            <div className={cn(tab !== 'players' && 'max-lg:hidden')}>
                                <PlayerPicker state={state} onNext={setNext} />
                            </div>
                            <div className={cn('space-y-4', tab !== 'more' && 'max-lg:hidden')}>
                                <div className="hidden grid-cols-4 gap-1 rounded-lg bg-muted/50 p-1 lg:grid" role="tablist" aria-label="Side panel">
                                    {(
                                        [
                                            ['show', 'Show'],
                                            ['teams', 'Teams'],
                                            ['chat', 'Chat'],
                                            ['reset', 'Reset'],
                                        ] as const
                                    ).map(([v, label]) => (
                                        <button
                                            key={v}
                                            role="tab"
                                            aria-selected={deskTab === v}
                                            onClick={() => setDeskTab(v)}
                                            className={cn(
                                                'rounded-md py-1.5 text-xs font-semibold transition-colors',
                                                deskTab === v ? 'bg-background text-foreground shadow' : 'text-muted-foreground hover:text-foreground'
                                            )}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                </div>
                                <div className={cn(deskTab !== 'show' && 'lg:hidden')}>
                                    <ShowControls meta={meta} />
                                </div>
                                <div className={cn(deskTab !== 'teams' && 'lg:hidden')}>
                                    <TeamsCard teams={teams} current={current} squads={squads} />
                                </div>
                                <div className={cn(deskTab !== 'chat' && 'lg:hidden')}>
                                    <ChatPanel
                                        open
                                        chatOn={meta.chat === true}
                                        slowS={meta.slow}
                                        className="h-[520px]"
                                        moderate={(m) => (
                                            <span className="flex shrink-0 gap-0.5 opacity-0 group-hover:opacity-100">
                                                <button title="Delete" onClick={() => run('Delete', () => deleteChat(m.id))} className="rounded p-0.5 hover:bg-muted">
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                                <button
                                                    title="Mute this user"
                                                    onClick={() => confirm(`Mute ${m.name}? They can no longer send messages.`) && run('Mute', () => banUser(m.uid))}
                                                    className="rounded p-0.5 text-destructive hover:bg-muted"
                                                >
                                                    <Ban className="h-3.5 w-3.5" />
                                                </button>
                                            </span>
                                        )}
                                    />
                                </div>
                                <div className={cn(deskTab !== 'reset' && 'lg:hidden')}>
                                    <DangerZone />
                                </div>
                            </div>
                        </aside>
                    </div>
                    {editPid && editResult?.status === 'sold' && (
                        <EditSale key={editPid} pid={editPid} r={editResult} current={current} onClose={() => setEditPid(null)} />
                    )}
                </>
            )}
        </div>
    );
}

/** Compact "on the block" strip: the full broadcast card is for viewers; here the desk must fit one screen. */
function BlockStrip({ c, trail }: { c: LiveCurrent; trail: BidStep[] }) {
    const leading = c.team && c.n > 0 ? getTeam(c.team) : undefined;
    const role = roleLabel(c.role);
    const badge =
        c.status === 'bidding'
            ? { text: 'Live', cls: 'bg-destructive text-white' }
            : c.status === 'sold'
              ? { text: 'Sold', cls: 'bg-success text-white' }
              : { text: 'Unsold', cls: 'bg-muted text-muted-foreground' };
    const recent = trail.slice(-4, -1).reverse();
    return (
        <div
            className="flex items-center gap-3 rounded-xl border border-border bg-card p-3 md:gap-4 md:p-4"
            style={leading ? { boxShadow: `inset 4px 0 0 ${leading.color}` } : undefined}
        >
            <PlayerAvatar photoKey={photoKeyForName(c.name)} name={c.name} className="h-14 w-14 shrink-0 rounded-lg md:h-20 md:w-20" />
            <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider">
                    <span className={cn('rounded px-1.5 py-0.5', badge.cls)}>{badge.text}</span>
                    {c.set && <span className="rounded bg-primary/15 px-1.5 py-0.5 text-primary">{c.set}</span>}
                    {c.os && <OverseasTag />}
                    {role && <span className="text-muted-foreground">{role}</span>}
                </div>
                <h2 className="mt-1 truncate font-display text-2xl font-bold uppercase leading-none tracking-wide md:text-4xl">{c.name}</h2>
                <p className="mt-1 truncate text-xs text-muted-foreground tabular-nums">
                    Base {formatLakhs(c.base)} · {c.n} {c.n === 1 ? 'bid' : 'bids'}
                    {recent.length > 0 && <> · before: {recent.map((s) => `${s.team ?? '—'} ${short(s.bid)}`).join(', ')}</>}
                </p>
            </div>
            <div className="shrink-0 text-right">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {c.status === 'sold' ? 'Sold for' : c.n > 0 ? 'Current bid' : 'Base price'}
                </div>
                <div className="font-display text-3xl font-bold leading-none tabular-nums md:text-5xl">{formatLakhs(c.n > 0 ? c.bid : c.base)}</div>
                {leading && (
                    <span className="mt-1 inline-block rounded px-1.5 py-0.5 text-xs font-bold" style={{ background: leading.color, color: leading.fg }}>
                        {leading.code}
                    </span>
                )}
            </div>
        </div>
    );
}

/** Bottom bar on phones (thumb reach), a normal row on desktop. */
function ActionBar({ children }: { children: React.ReactNode }) {
    return (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-stretch gap-2 border-t border-border bg-background/95 px-3 pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2 backdrop-blur lg:static lg:z-auto lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
            {children}
        </div>
    );
}

function NextButton({ next }: { next: NextPick | null }) {
    return (
        <Button size="lg" className="h-12 min-w-0 flex-1 justify-start gap-2 text-left lg:h-14" disabled={!next} onClick={() => next?.go()}>
            <SkipForward className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">
                <span className="font-bold">Next player</span>
                <span className="ml-2 text-xs font-normal opacity-80">{next ? next.label : 'none left in this list'}</span>
            </span>
            <kbd className="hidden rounded bg-black/20 px-1 text-[10px] lg:inline">N</kbd>
        </Button>
    );
}

function EmptyDesk({ next, onBrowse }: { next: NextPick | null; onBrowse: () => void }) {
    return (
        <div className="space-y-3 rounded-xl border border-dashed border-border bg-card/60 p-6 text-center">
            <Gavel className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="font-display text-2xl font-bold uppercase tracking-wide">No player on the block</p>
            <p className="text-sm text-muted-foreground">
                Bring up the next one, or pick anyone from the player list
                <span className="hidden lg:inline"> on the right (press / to search)</span>.
            </p>
            <Button variant="outline" size="sm" className="lg:hidden" onClick={onBrowse}>
                <Users />
                Browse players
            </Button>
            <ActionBar>
                <NextButton next={next} />
            </ActionBar>
        </div>
    );
}

const cardData = (r: LiveResult) => ({
    lot: POOL_BY_ID.get(playerId(r.name))?.sr ?? null,
    country: POOL_BY_ID.get(playerId(r.name))?.country ?? null,
    name: r.name,
    status: r.status,
    team: r.team,
    price: r.price,
    base: r.base,
    role: r.role,
    os: r.os,
    set: r.set,
});

// ---- Bidding -----------------------------------------------------------------

/** Quick raises on top of the current bid (lakhs). Keys Q W E R T Y I (U is Unsold). */
const RAISES = [5, 10, 20, 25, 50, 100, 200];
const RAISE_KEYS = 'QWERTYI';
/** 1..9, 0 = TEAMS[0..9] */
const TEAM_KEYS = '1234567890';

type Raise = { kind: 'next' } | { kind: 'plus'; by: number } | { kind: 'exact'; amount: number };
const short = (l: number) => formatLakhs(l).replace('₹', '').replace(' ', '');

function BidPanel({
    state,
    onResult,
    next,
}: {
    state: ReturnType<typeof useAuction>['state'];
    onResult: (pid: string) => void;
    next: NextPick | null;
}) {
    const c = state.current!;
    const [busy, setBusy] = useState(false);
    const [raise, setRaise] = useState<Raise>({ kind: 'next' });
    const [exact, setExact] = useState('');
    const [unit, setUnit] = useState<'L' | 'Cr'>('Cr');
    // Undo history for this player (local: one operator). Panel is keyed by player, so it resets per player.
    const [history, setHistory] = useState<{ bid: number; team: string | null; n: number }[]>([]);

    const bidding = c.status === 'bidding';
    const amountFor = (r: Raise) => (r.kind === 'exact' ? r.amount : r.kind === 'plus' && c.n > 0 ? c.bid + r.by : nextBid(c));
    const amount = amountFor(raise);
    const tooLow = amount <= (c.n > 0 ? c.bid : c.base - 1);

    // a bid (from anyone) puts the raise back to the normal increment
    const [seen, setSeen] = useState(c.n);
    if (seen !== c.n) {
        setSeen(c.n);
        setRaise({ kind: 'next' });
    }

    const act = async (label: string, fn: () => Promise<unknown>) => {
        setBusy(true);
        const ok = await run(label, fn);
        setBusy(false);
        return ok;
    };

    const bid = (team: string) => {
        if (!bidding || busy || tooLow || (c.team === team && c.n > 0)) return;
        setHistory((h) => [...h, { bid: c.bid, team: c.team ?? null, n: c.n }]);
        void act('Bid', () => setBid(amount, team, c.n + 1)).then(() => setExact(''));
    };

    const undo = () => {
        if (busy) return;
        // After the hammer, undo means undo the result: money back, bidding reopens at the last
        // bid. (Replaying the bid history here used to reopen a sold player with the team still charged.)
        if (!bidding) {
            const r = state.results[c.pid];
            if (r && confirm(`Undo the ${r.status === 'sold' ? `sale of ${c.name} to ${r.team} for ${formatLakhs(r.price)}` : `UNSOLD for ${c.name}`}? Bidding reopens.`))
                void act('Undo result', () => revertResult(c.pid, r, c));
            return;
        }
        const prev = history[history.length - 1];
        if (!prev) return;
        setHistory((h) => h.slice(0, -1));
        void act('Undo bid', () => setBid(prev.bid, prev.team, prev.n));
    };

    const sell = () => {
        if (busy || !bidding || !c.team || c.n === 0) return;
        const t = state.teams[c.team];
        const problems = [
            t && t.purse < c.bid && `${c.team} has only ${formatLakhs(t.purse)} left`,
            t && t.n >= SQUAD_LIMIT && `${c.team} already has ${t.n} players`,
            t && c.os && t.os >= OVERSEAS_LIMIT && `${c.team} already has ${t.os} overseas players`,
        ].filter(Boolean);
        if (problems.length && !confirm(`${problems.join('\n')}\n\nSell anyway?`)) return;
        void act('Sold', () => markSold(c, state.results[c.pid])).then((ok) => ok && onResult(c.pid));
    };

    const unsold = () => {
        if (busy || !bidding) return;
        if (c.n > 0 && !confirm(`${c.n} bid(s) placed. Mark ${c.name} UNSOLD anyway?`)) return;
        void act('Unsold', () => markUnsold(c, state.results[c.pid])).then((ok) => ok && onResult(c.pid));
    };

    // Keyboard (not while typing): 1–0 team bids, Q–I raise, Esc normal raise, S sold, U unsold, Z / Ctrl+Z undo
    const latest = useRef({ bid, undo, sell, unsold, n: c.n });
    useEffect(() => {
        latest.current = { bid, undo, sell, unsold, n: c.n };
    });
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const L = latest.current;
            const k = e.key.toLowerCase();
            const typing = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]');
            if ((e.ctrlKey || e.metaKey) && k === 'z' && !typing) {
                e.preventDefault();
                return L.undo();
            }
            if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || typing || document.querySelector('[role="dialog"]')) return;
            const ti = TEAM_KEYS.indexOf(k);
            if (ti >= 0 && TEAMS[ti]) {
                e.preventDefault();
                return L.bid(TEAMS[ti].code);
            }
            const ri = RAISE_KEYS.toLowerCase().indexOf(k);
            if (ri >= 0 && L.n > 0) return setRaise({ kind: 'plus', by: RAISES[ri] });
            if (k === 'escape') return setRaise({ kind: 'next' });
            if (k === 's') return L.sell();
            if (k === 'u') return L.unsold();
            if (k === 'z') return L.undo();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    const raises: Raise[] = [{ kind: 'next' }, ...(c.n > 0 ? RAISES.map((by) => ({ kind: 'plus' as const, by })) : [])];
    const same = (a: Raise, b: Raise) => a.kind === b.kind && (a.kind !== 'plus' || (b.kind === 'plus' && a.by === b.by));

    return (
        <section aria-label="Bidding" className="space-y-3 rounded-xl border border-border bg-card p-3 md:p-4">
            {bidding ? (
                <>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <div className="flex items-baseline gap-2">
                            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Next bid</span>
                            <span className={cn('font-display text-3xl font-bold tabular-nums md:text-4xl', tooLow && 'text-destructive')}>{formatLakhs(amount)}</span>
                        </div>
                        <span className="hidden text-xs text-muted-foreground xl:inline">tap the team that raised the paddle</span>
                        <form
                            className={cn('ml-auto flex items-center gap-1 rounded-md border p-0.5', raise.kind === 'exact' ? 'border-primary' : 'border-border')}
                            onSubmit={(e) => {
                                e.preventDefault();
                                // "1,5" and "1.5" both work
                                const v = Number(exact.trim().replace(',', '.'));
                                if (!(v > 0)) return;
                                setRaise({ kind: 'exact', amount: unit === 'Cr' ? crToLakhs(v) : Math.round(v) });
                            }}
                        >
                            <Input
                                value={exact}
                                onChange={(e) => setExact(e.target.value)}
                                inputMode="decimal"
                                placeholder="Exact"
                                aria-label="Exact bid amount"
                                className="h-8 w-16 border-0 md:w-20"
                            />
                            <select aria-label="Unit" value={unit} onChange={(e) => setUnit(e.target.value as 'L' | 'Cr')} className="h-8 rounded bg-background px-1 text-sm">
                                <option value="Cr">Cr</option>
                                <option value="L">L</option>
                            </select>
                            <Button size="sm" type="submit" variant="secondary" className="h-8">
                                Set
                            </Button>
                        </form>
                    </div>

                    {/* Raise chips: one swipeable row on phones */}
                    <div
                        className="-mx-3 flex gap-1.5 overflow-x-auto px-3 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0"
                        role="radiogroup"
                        aria-label="Raise by"
                    >
                        {raises.map((r, i) => (
                            <button
                                key={i}
                                role="radio"
                                aria-checked={same(raise, r)}
                                onClick={() => setRaise(r)}
                                className={cn(
                                    'flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-2 text-sm font-semibold tabular-nums transition-colors',
                                    same(raise, r) ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-muted/40 hover:bg-muted'
                                )}
                            >
                                {r.kind === 'next' ? (c.n > 0 ? `+${short(nextBid(c) - c.bid)}` : 'Base') : `+${short(r.kind === 'plus' ? r.by : 0)}`}
                                <kbd className="hidden text-[9px] opacity-60 lg:inline">{r.kind === 'next' ? 'Esc' : RAISE_KEYS[i - 1]}</kbd>
                            </button>
                        ))}
                    </div>
                </>
            ) : (
                <p className="text-sm text-muted-foreground">
                    {c.status === 'sold' ? `Sold to ${c.team} for ${formatLakhs(c.bid)}.` : 'Unsold.'} Bring up the next player.
                </p>
            )}

            {/* The ten teams: tap = that team bids the amount above */}
            <div className="grid grid-cols-5 gap-1.5 md:gap-2" role="group" aria-label="Bid for team">
                {TEAMS.map((t, i) => {
                    const s = state.teams[t.code];
                    const holding = c.team === t.code && c.n > 0;
                    const cantAfford = s && s.purse < amount;
                    const full = s && (s.n >= SQUAD_LIMIT || (c.os && s.os >= OVERSEAS_LIMIT));
                    const left = s ? (holding ? s.purse - c.bid : s.purse) : null;
                    return (
                        <button
                            key={t.code}
                            disabled={!bidding || busy || holding || tooLow}
                            onClick={() => bid(t.code)}
                            className={cn(
                                'relative flex min-h-16 flex-col items-center justify-center rounded-lg border-2 px-1 py-2 text-center transition active:scale-95 disabled:opacity-40 md:min-h-20 lg:min-h-24',
                                holding ? 'border-white ring-2 ring-white/40 disabled:opacity-100' : 'border-transparent',
                                (cantAfford || full) && !holding && 'ring-2 ring-destructive'
                            )}
                            style={{ background: t.color, color: t.fg }}
                            title={cantAfford ? 'Not enough purse' : full ? 'Squad or overseas limit reached' : holding ? 'Highest bidder' : `${t.code} bids ${formatLakhs(amount)}`}
                        >
                            <kbd className="absolute right-1.5 top-1 hidden text-[10px] opacity-60 lg:block">{TEAM_KEYS[i]}</kbd>
                            <span className="font-display text-lg font-bold leading-none md:text-2xl lg:text-3xl">{t.code}</span>
                            <span className="mt-1 text-[10px] font-semibold leading-none opacity-90 tabular-nums md:text-xs">{left != null ? short(left) : '—'}</span>
                            <span className="mt-0.5 hidden text-[10px] leading-none opacity-70 tabular-nums sm:block">
                                {s ? `${s.n}/${SQUAD_LIMIT} · ${s.os}/${OVERSEAS_LIMIT} OS` : ''}
                            </span>
                            {holding && <span className="mt-0.5 text-[9px] font-bold uppercase leading-none">Leading</span>}
                        </button>
                    );
                })}
            </div>

            <ActionBar>
                {bidding ? (
                    <>
                        <Button variant="secondary" className="h-12 shrink-0 px-3 lg:h-14" disabled={busy || history.length === 0} onClick={undo} title="Undo bid (Z or Ctrl+Z)">
                            <Undo2 />
                            <span className="hidden sm:inline">Undo</span>
                            <kbd className="hidden text-[10px] opacity-60 lg:inline">Z</kbd>
                        </Button>
                        <Button variant="outline" className="h-12 shrink-0 px-3 lg:h-14" disabled={busy || !bidding} onClick={unsold}>
                            Unsold <kbd className="hidden text-[10px] opacity-60 lg:inline">U</kbd>
                        </Button>
                        <Button variant="success" size="lg" className="h-12 min-w-0 flex-1 text-base lg:h-14 lg:text-lg" disabled={busy || !bidding || !c.team || c.n === 0} onClick={sell}>
                            <Gavel />
                            <span className="truncate">SOLD{c.team && c.n > 0 ? ` · ${c.team} ${short(c.bid)}` : ''}</span>
                            <kbd className="hidden text-[10px] opacity-60 lg:inline">S</kbd>
                        </Button>
                    </>
                ) : (
                    <NextButton next={next} />
                )}
            </ActionBar>
            <p className="hidden text-[11px] text-muted-foreground lg:block">
                Keys: <kbd>1–0</kbd> team bids · <kbd>Q W E R T Y I</kbd> raise · <kbd>Esc</kbd> normal raise · <kbd>S</kbd> sold · <kbd>U</kbd> unsold · <kbd>Z</kbd> undo ·{' '}
                <kbd>N</kbd> next player · <kbd>/</kbd> search
            </p>
        </section>
    );
}

/** Fix a sale: wrong team clicked or wrong price. */
function EditSale({ pid, r, current, onClose }: { pid: string; r: LiveResult; current: LiveCurrent | null; onClose: () => void }) {
    const [team, setTeam] = useState(r.team ?? TEAMS[0].code);
    const [price, setPrice] = useState(String((r.price ?? 0) / 100));
    const [busy, setBusy] = useState(false);
    const lakhs = crToLakhs(Number(price.trim().replace(',', '.')));
    const bad = !(lakhs > 0);
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
            <form
                role="dialog"
                aria-modal="true"
                aria-label={`Correct sale of ${r.name}`}
                className="w-full max-w-sm space-y-4 rounded-xl border border-border bg-card p-5 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
                onSubmit={async (e) => {
                    e.preventDefault();
                    if (bad) return;
                    setBusy(true);
                    const ok = await run('Edit sale', () => editSale(pid, r, team, lakhs, current));
                    setBusy(false);
                    if (ok) {
                        toast.success('Sale updated');
                        onClose();
                    }
                }}
            >
                <p className="font-semibold">Correct sale · {r.name}</p>
                <p className="text-xs text-muted-foreground">
                    Now: {r.team} for {formatLakhs(r.price)}. Purses and squad counts move with it.
                </p>
                <div>
                    <label className={fieldLabel} htmlFor="edit-team">
                        Team
                    </label>
                    <select id="edit-team" value={team} onChange={(e) => setTeam(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm">
                        {TEAMS.map((t) => (
                            <option key={t.code} value={t.code}>
                                {t.code} — {t.name}
                            </option>
                        ))}
                    </select>
                </div>
                <div>
                    <label className={fieldLabel} htmlFor="edit-price">
                        Price (₹ Cr)
                    </label>
                    <Input id="edit-price" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" className={cn(bad && 'border-destructive')} autoFocus />
                    {!bad && <p className="mt-1 text-xs text-muted-foreground">{formatLakhs(lakhs)}</p>}
                </div>
                <div className="flex justify-end gap-2">
                    <Button type="button" variant="ghost" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button type="submit" disabled={busy || bad || (team === r.team && lakhs === r.price)}>
                        Save
                    </Button>
                </div>
            </form>
        </div>
    );
}

const POOL = (poolData as AuctionPool).players;
const POOL_BY_ID = new Map(POOL.map((p) => [playerId(p.name), p]));

// ---- Show state, teams, danger zone ------------------------------------------------

const STATES: { v: ShowState; label: string }[] = [
    { v: 'pre', label: 'Not started' },
    { v: 'live', label: 'Live' },
    { v: 'break', label: 'Break' },
    { v: 'ended', label: 'Ended' },
];

function ShowControls({ meta }: { meta: LiveMeta }) {
    // Drafts: null = not edited, show the live value
    const [msgDraft, setMsg] = useState<string | null>(null);
    const [streamDraft, setStream] = useState<string | null>(null);
    const msg = msgDraft ?? meta.msg ?? '';
    const stream = streamDraft ?? meta.stream ?? '';

    const save = (patch: Partial<LiveMeta>) =>
        run('Save', () => setMeta({ ...meta, ...patch })).then((ok) => {
            if (!ok) return;
            if ('msg' in patch) setMsg(null);
            if ('stream' in patch) setStream(null);
        });
    const streamBad = stream.trim() !== '' && !/^https:\/\//.test(stream.trim());

    return (
        <Card>
            <CardHeader className="pb-2">
                <CardTitle className="text-base">Show</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
                <div className="grid grid-cols-4 gap-1">
                    {STATES.map((s) => (
                        <Button key={s.v} size="sm" variant={meta.state === s.v ? 'default' : 'secondary'} onClick={() => save({ state: s.v })}>
                            {s.label}
                        </Button>
                    ))}
                </div>
                <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        save({ msg });
                    }}
                >
                    <Input value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={200} placeholder="Banner message (empty = none)" />
                    <Button size="sm" type="submit" variant="secondary" disabled={msg === (meta.msg ?? '')}>
                        Set
                    </Button>
                </form>
                <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (!streamBad) save({ stream });
                    }}
                >
                    <Input
                        value={stream}
                        onChange={(e) => setStream(e.target.value)}
                        placeholder="https://youtube.com/live/..."
                        className={cn(streamBad && 'border-destructive')}
                    />
                    <Button size="sm" type="submit" variant="secondary" disabled={streamBad || stream === (meta.stream ?? '')}>
                        Set
                    </Button>
                </form>
                <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={meta.chat === true} onChange={(e) => save({ chat: e.target.checked })} className="h-4 w-4" />
                    Chat open
                    <span className="text-xs text-muted-foreground">(close it instantly if spam starts)</span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                    <input
                        type="checkbox"
                        checked={meta.widget === true}
                        onChange={(e) => save({ widget: e.target.checked })}
                        className="mt-0.5 h-4 w-4"
                    />
                    <span>
                        <span className="font-medium">Use Embedded Chat (backup)</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                            Off (default) = our Firebase chat. Tick only if Firebase chat has trouble; needs NEXT_PUBLIC_EMBEDDED_CHAT_TOKEN. Admin console always stays on Firebase.
                        </span>
                    </span>
                </label>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span>Chat speed</span>
                    <div className="flex gap-1" role="radiogroup" aria-label="Chat slow mode">
                        {CHAT_SLOW_OPTIONS.map((s) => {
                            const on = (meta.slow ?? 3) === s;
                            return (
                                <Button key={s} size="sm" role="radio" aria-checked={on} variant={on ? 'default' : 'secondary'} onClick={() => save({ slow: s })}>
                                    {s === 3 ? 'Normal 3s' : `${s}s`}
                                </Button>
                            );
                        })}
                    </div>
                    <span className="text-xs text-muted-foreground">seconds between one person&apos;s messages</span>
                </div>
            </CardContent>
        </Card>
    );
}

function TeamsCard({ teams, current, squads }: { teams: Record<string, LiveTeam>; current: LiveCurrent | null; squads: ReturnType<typeof useSquads> }) {
    const { players, purses, loading } = squads;
    const [busy, setBusy] = useState(false);

    // From the retention data: purse left (₹ Cr -> lakhs), retained squad and overseas counts
    const fromSquads = useMemo(() => {
        const out: Record<string, LiveTeam> = {};
        for (const t of TEAMS) {
            const kept = players.filter((p) => p.team_code === t.code && p.status === 'retained');
            const purse = purses[t.code];
            out[t.code] = { purse: purse == null ? 0 : crToLakhs(purse), n: kept.length, os: kept.filter((p) => p.country).length };
        }
        return out;
    }, [players, purses]);

    const missingPurse = TEAMS.filter((t) => purses[t.code] == null).map((t) => t.code);
    const seeded = Object.keys(teams).length > 0;

    const seed = async () => {
        const warn = missingPurse.length ? `\n\nNo purse set for: ${missingPurse.join(', ')} (they start at ₹0).` : '';
        if (!confirm(`${seeded ? 'OVERWRITE' : 'Set'} all 10 teams' purse and squad counts from the retention data?${warn}`)) return;
        setBusy(true);
        if (await run('Seed teams', () => seedTeams(fromSquads))) toast.success('Teams seeded');
        setBusy(false);
    };

    return (
        <Card>
            <CardHeader className="flex-row items-center justify-between pb-2">
                <CardTitle className="text-base">Teams</CardTitle>
                <Button size="sm" variant={seeded ? 'ghost' : 'default'} disabled={busy || loading} onClick={seed}>
                    {seeded ? 'Re-seed from retention' : 'Seed from retention'}
                </Button>
            </CardHeader>
            <CardContent>
                <table className="w-full text-sm tabular-nums">
                    <tbody>
                        {TEAMS.map((t) => {
                            const s = teams[t.code];
                            const held = heldBid(t.code, current);
                            const purse = livePurse(t.code, s, current);
                            return (
                                <tr key={t.code} className="border-b border-border last:border-0">
                                    <td className="py-1">
                                        <TeamChip code={t.code} />
                                    </td>
                                    <td
                                        className={cn('py-1 text-right font-semibold', held > 0 && 'text-primary', purse != null && purse < 0 && 'text-destructive')}
                                        title={held && s ? `${formatLakhs(s.purse)} before this bid; ${formatLakhs(held)} on hold` : undefined}
                                    >
                                        {purse != null ? formatLakhs(purse) : '—'}
                                    </td>
                                    <td className={cn('py-1 text-right', s && s.n >= SQUAD_LIMIT && 'text-destructive')}>{s ? `${s.n}/${SQUAD_LIMIT}` : ''}</td>
                                    <td className={cn('py-1 text-right', s && s.os >= OVERSEAS_LIMIT && 'text-destructive')}>
                                        {s ? `${s.os}/${OVERSEAS_LIMIT} OS` : ''}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </CardContent>
        </Card>
    );
}

function DangerZone() {
    return (
        <Card className="border-destructive/40">
            <CardHeader className="pb-2">
                <CardTitle className="text-base text-destructive">After test runs</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => confirm('Clear the player on screen?') && run('Clear', clearCurrent)}>
                    Clear current
                </Button>
                <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                        prompt('This deletes ALL sold/unsold results. Re-seed teams afterwards. Type RESET to confirm.') === 'RESET' &&
                        run('Reset', resetAuction).then((ok) => ok && toast.success('Results cleared. Now re-seed teams.'))
                    }
                >
                    Reset results
                </Button>
                <Button size="sm" variant="outline" onClick={() => confirm('Delete every chat message?') && run('Clear chat', clearChat)}>
                    Clear chat
                </Button>
            </CardContent>
        </Card>
    );
}
