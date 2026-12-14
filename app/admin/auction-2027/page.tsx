'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { toast, Toaster } from 'sonner';
import { Ban, Gavel, ImageDown, RotateCcw, Trash2, Undo2, WifiOff } from 'lucide-react';
import AdminGate, { type AdminCtx } from '@/components/AdminGate';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TeamChip } from '@/components/retention';
import ChatPanel from '@/components/auction/ChatPanel';
import ResultCardPanel from '@/components/auction/ResultCardPanel';
import { CurrentPlayer, LiveDot, ResultsList } from '@/components/auction/parts';
import { useAuction } from '@/lib/useAuction';
import { useSquads } from '@/lib/useSquads';
import { firebaseConfigured } from '@/lib/firebase';
import {
    BASE_PRICES,
    CHAT_PRUNE_MS,
    ROLES,
    crToLakhs,
    formatLakhs,
    nextBid,
    playerId,
    type LiveMeta,
    type LiveResult,
    type LiveTeam,
    type Role,
    type ShowState,
} from '@/lib/auction';
import {
    banUser,
    bringPlayer,
    clearChat,
    clearCurrent,
    deleteChat,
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
import { CAPPED_LABEL, setLabel, type AuctionPool, type PoolPlayer } from '@/lib/auctionPool';
import { OVERSEAS_LIMIT, SQUAD_LIMIT, TEAMS } from '@/lib/teams';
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

    return (
        <div className="mx-auto max-w-7xl px-4 pb-24 pt-8 md:px-8">
            <Toaster position="top-right" theme="dark" />
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">IPL 2027 · Admin</p>
                    <h1 className="font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">Auction console</h1>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <LiveDot on={connected} label={connected ? 'Firebase connected' : fbState === 'error' ? 'Not connected' : 'Connecting…'} />
                    <Button asChild variant="outline" size="sm">
                        <Link href="/auction-2027" target="_blank">
                            Open viewer
                        </Link>
                    </Button>
                    <Button asChild variant="ghost" size="sm">
                        <Link href="/admin/retention">Retention control</Link>
                    </Button>
                    <Button onClick={() => ctx.logout()} variant="ghost" size="sm">
                        Log out
                    </Button>
                    {ctx.userMenu}
                </div>
            </div>

            {fbState === 'error' && (
                <div className="mt-6 rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm">
                    Could not sign in to Firebase: {fbError}
                </div>
            )}

            {fbState === 'ready' && loaded && !connected && (
                <div className="sticky top-16 z-30 mt-6 flex items-center gap-2 rounded-lg border border-destructive/60 bg-destructive/15 p-3 text-sm font-medium">
                    <WifiOff className="h-4 w-4 text-destructive" />
                    Offline. Clicks are queued and sent when the connection returns; viewers are not seeing them yet.
                </div>
            )}

            {fbState === 'ready' && (
                <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
                    <div className="min-w-0 space-y-6">
                        <CurrentPlayer c={current} trail={trail} />
                        {current && <BidPanel key={current.pid} state={state} onResult={setCardPid} />}
                        {cardPid && cardResult && (
                            <ResultCardPanel
                                // remount (fresh render) when the result itself changes
                                key={`${cardPid}-${cardResult.status}-${cardResult.team ?? ''}-${cardResult.price ?? ''}`}
                                data={cardData(cardResult)}
                                onClose={() => setCardPid(null)}
                            />
                        )}
                        <NextPlayer state={state} />
                        <ResultsList
                            results={results}
                            action={(pid, r) => (
                                <>
                                    <Button size="icon" variant="ghost" title="Share card" onClick={() => setCardPid(pid)}>
                                        <ImageDown />
                                    </Button>
                                    <Button
                                        size="icon"
                                        variant="ghost"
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
                    <div className="space-y-6">
                        <ShowControls meta={meta} />
                        <TeamsCard teams={teams} squads={squads} />
                        <ChatPanel
                            open
                            chatOn={meta.chat === true}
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
                        <DangerZone />
                    </div>
                </div>
            )}
        </div>
    );
}

const cardData = (r: LiveResult) => ({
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

function BidPanel({ state, onResult }: { state: ReturnType<typeof useAuction>['state']; onResult: (pid: string) => void }) {
    const c = state.current!;
    const [busy, setBusy] = useState(false);
    const [custom, setCustom] = useState('');
    // Undo history for this player (local: one operator). Panel is keyed by player, so it resets per player.
    const [history, setHistory] = useState<{ bid: number; team: string | null; n: number }[]>([]);

    const bidding = c.status === 'bidding';
    const next = nextBid(c);
    // "1,5" and "1.5" both mean ₹1.5 Cr
    const customL = custom.trim() ? crToLakhs(Number(custom.trim().replace(',', '.'))) : null;
    const customBad = customL != null && (!Number.isFinite(customL) || customL <= (c.n > 0 ? c.bid : c.base - 1));

    const act = async (label: string, fn: () => Promise<unknown>) => {
        setBusy(true);
        const ok = await run(label, fn);
        setBusy(false);
        return ok;
    };

    const bid = (team: string) => {
        const amount = customL ?? next;
        setHistory((h) => [...h, { bid: c.bid, team: c.team ?? null, n: c.n }]);
        act('Bid', () => setBid(amount, team, c.n + 1)).then(() => setCustom(''));
    };

    const undo = () => {
        const prev = history[history.length - 1];
        if (!prev) return;
        setHistory((h) => h.slice(0, -1));
        act('Undo bid', () => setBid(prev.bid, prev.team, prev.n));
    };

    // Keyboard: Ctrl/Cmd+Z = undo last bid
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !(e.target instanceof HTMLInputElement)) {
                e.preventDefault();
                undo();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    return (
        <Card>
            <CardContent className="space-y-4 p-4">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Gavel className="h-4 w-4 text-primary" />
                    <span className="font-semibold">{bidding ? `Next bid ${formatLakhs(customL ?? next)}` : `Player is ${c.status}`}</span>
                    <span className="text-muted-foreground">· click the team that raised the paddle</span>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {TEAMS.map((t) => {
                        const s = state.teams[t.code];
                        const amount = customL ?? next;
                        const holding = c.team === t.code && c.n > 0;
                        const cantAfford = s && s.purse < amount;
                        const full = s && (s.n >= SQUAD_LIMIT || (c.os && s.os >= OVERSEAS_LIMIT));
                        return (
                            <button
                                key={t.code}
                                disabled={!bidding || busy || holding || customBad}
                                onClick={() => bid(t.code)}
                                className={cn(
                                    'rounded-lg border-2 p-2 text-left transition active:scale-95 disabled:opacity-40',
                                    holding ? 'border-primary' : 'border-transparent',
                                    (cantAfford || full) && 'ring-2 ring-destructive'
                                )}
                                style={{ background: t.color, color: t.fg }}
                                title={cantAfford ? 'Not enough purse' : full ? 'Squad or overseas limit reached' : undefined}
                            >
                                <div className="font-display text-xl font-bold">{t.code}</div>
                                <div className="text-[11px] opacity-80">{s ? `${formatLakhs(s.purse)} left` : '—'}</div>
                            </button>
                        );
                    })}
                </div>

                <div className="flex flex-wrap items-end gap-2">
                    <div>
                        <label className={fieldLabel}>Custom bid (₹ Cr)</label>
                        <Input
                            value={custom}
                            onChange={(e) => setCustom(e.target.value)}
                            inputMode="decimal"
                            placeholder={String(next / 100)}
                            className={cn('w-32', customBad && 'border-destructive')}
                        />
                    </div>
                    <Button variant="secondary" disabled={busy || history.length === 0} onClick={undo} title="Ctrl+Z">
                        <Undo2 />
                        Undo bid
                    </Button>
                    <div className="ml-auto flex gap-2">
                        <Button
                            variant="outline"
                            disabled={busy || !bidding}
                            onClick={() =>
                                (c.n === 0 || confirm(`${c.n} bid(s) placed. Mark ${c.name} UNSOLD anyway?`)) &&
                                act('Unsold', () => markUnsold(c)).then((ok) => ok && onResult(c.pid))
                            }
                        >
                            Unsold
                        </Button>
                        <Button
                            variant="success"
                            size="lg"
                            disabled={busy || !bidding || !c.team || c.n === 0}
                            onClick={() => {
                                const t = c.team ? state.teams[c.team] : undefined;
                                const problems = [
                                    t && t.purse < c.bid && `${c.team} has only ${formatLakhs(t.purse)} left`,
                                    t && t.n >= SQUAD_LIMIT && `${c.team} already has ${t.n} players`,
                                    t && c.os && t.os >= OVERSEAS_LIMIT && `${c.team} already has ${t.os} overseas players`,
                                ].filter(Boolean);
                                if (problems.length && !confirm(`${problems.join('\n')}\n\nSell anyway?`)) return;
                                act('Sold', () => markSold(c)).then((ok) => ok && onResult(c.pid));
                            }}
                        >
                            <Gavel />
                            Sold{c.team && c.n > 0 ? ` to ${c.team} · ${formatLakhs(c.bid)}` : ''}
                        </Button>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}

// ---- Next player ---------------------------------------------------------------

const POOL = (poolData as AuctionPool).players;
const POOL_BY_ID = new Map(POOL.map((p) => [playerId(p.name), p]));

function NextPlayer({ state }: { state: ReturnType<typeof useAuction>['state'] }) {
    const [name, setName] = useState('');
    const [role, setRole] = useState<Role | ''>('');
    const [os, setOs] = useState(false);
    const [base, setBase] = useState(50);
    const [set, setSet] = useState('');
    const [busy, setBusy] = useState(false);

    // Next official-list player (auction order) not yet sold/unsold and not on screen
    const upNext = POOL.find((p) => !state.results[playerId(p.name)] && state.current?.pid !== playerId(p.name));
    const done = POOL.filter((p) => state.results[playerId(p.name)]).length;

    const fill = (p: PoolPlayer) => {
        setName(p.name);
        setRole(p.role);
        setOs(p.os);
        setBase(p.base);
        setSet(setLabel(p));
    };

    const onName = (v: string) => {
        setName(v);
        const hit = POOL_BY_ID.get(playerId(v));
        if (hit) fill(hit);
    };

    const bringNow = async (p: PoolPlayer) => {
        const c = state.current;
        if (c && c.status === 'bidding' && c.n > 0 && !confirm(`${c.name} still has a live bid (${formatLakhs(c.bid)}). Replace anyway?`)) return;
        setBusy(true);
        await run('Bring up', () => bringPlayer({ name: p.name, role: p.role, os: p.os, base: p.base, set: setLabel(p) }));
        setBusy(false);
    };

    const pid = playerId(name);
    const already = pid ? state.results[pid] : undefined;
    const c = state.current;

    const go = async () => {
        if (!name.trim()) return;
        if (c && c.status === 'bidding' && c.n > 0 && !confirm(`${c.name} still has a live bid (${formatLakhs(c.bid)}). Replace anyway?`)) return;
        if (already && !confirm(`${name} is already ${already.status}. Bring up again?`)) return;
        setBusy(true);
        const ok = await run('Bring up', () => bringPlayer({ name, role: role || null, os, base, set }));
        setBusy(false);
        if (ok) {
            setName('');
            setRole('');
            setOs(false);
        }
    };

    return (
        <Card>
            <CardHeader className="pb-2">
                <CardTitle className="text-base">Next player</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">
                    Official list: {done}/{POOL.length} done
                </p>
                {upNext ? (
                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/40 bg-primary/5 p-3">
                        <div className="min-w-0 flex-1">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-primary">
                                Up next · #{upNext.sr} · {setLabel(upNext)}
                            </p>
                            <p className="truncate font-semibold">
                                {upNext.name}{' '}
                                <span className="text-sm font-normal text-muted-foreground">
                                    {upNext.country} · {ROLES.find((r) => r.code === upNext.role)?.label} · {CAPPED_LABEL[upNext.capped]} · base{' '}
                                    {formatLakhs(upNext.base)}
                                </span>
                            </p>
                        </div>
                        <Button size="sm" variant="secondary" onClick={() => fill(upNext)}>
                            Edit first
                        </Button>
                        <Button size="sm" disabled={busy} onClick={() => bringNow(upNext)}>
                            Bring up now
                        </Button>
                    </div>
                ) : (
                    <p className="text-sm text-muted-foreground">Every player on the official list is done. Type a name to bring one back (accelerated round).</p>
                )}
                <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
                    <div>
                        <label className={fieldLabel}>Name</label>
                        <Input list="auction-pool" value={name} onChange={(e) => onName(e.target.value)} placeholder="Type or pick a player" />
                        <datalist id="auction-pool">
                            {POOL.map((p) => (
                                <option key={p.sr} value={p.name}>
                                    {`#${p.sr} ${p.set} · ${formatLakhs(p.base)}`}
                                </option>
                            ))}
                        </datalist>
                        {already && <p className="mt-1 text-xs text-warning">Already {already.status}</p>}
                    </div>
                    <div>
                        <label className={fieldLabel}>Role</label>
                        <select
                            value={role}
                            onChange={(e) => setRole(e.target.value as Role | '')}
                            className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                        >
                            <option value="">—</option>
                            {ROLES.map((r) => (
                                <option key={r.code} value={r.code}>
                                    {r.label}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className={fieldLabel}>Base price</label>
                        <select
                            value={base}
                            onChange={(e) => setBase(Number(e.target.value))}
                            className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                        >
                            {[...new Set([...BASE_PRICES, base])]
                                .sort((a, b) => a - b)
                                .map((b) => (
                                    <option key={b} value={b}>
                                        {formatLakhs(b)}
                                    </option>
                                ))}
                        </select>
                    </div>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                    <label className="flex h-10 items-center gap-2 text-sm">
                        <input type="checkbox" checked={os} onChange={(e) => setOs(e.target.checked)} className="h-4 w-4" />
                        Overseas
                    </label>
                    <div>
                        <label className={fieldLabel}>Set (optional)</label>
                        <Input value={set} onChange={(e) => setSet(e.target.value)} maxLength={40} placeholder="Marquee 1" className="w-44" />
                    </div>
                    <Button className="ml-auto" disabled={busy || !name.trim()} onClick={go}>
                        Bring to auction
                    </Button>
                </div>
            </CardContent>
        </Card>
    );
}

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
            </CardContent>
        </Card>
    );
}

function TeamsCard({ teams, squads }: { teams: Record<string, LiveTeam>; squads: ReturnType<typeof useSquads> }) {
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
                            return (
                                <tr key={t.code} className="border-b border-border last:border-0">
                                    <td className="py-1">
                                        <TeamChip code={t.code} />
                                    </td>
                                    <td className="py-1 text-right font-semibold">{s ? formatLakhs(s.purse) : '—'}</td>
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
