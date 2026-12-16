'use client';

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Dices, Globe2, Plus, SkipForward, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { BASE_PRICES, ROLES, formatLakhs, playerId, type LiveState, type Role } from '@/lib/auction';
import { bringPlayer, type NewPlayer } from '@/lib/auctionAdmin';
import poolData from '@/lib/auction-pool-2027.json';
import { CAPPED_LABEL, setLabel, type AuctionPool, type PoolPlayer } from '@/lib/auctionPool';
import { cn } from '@/lib/utils';

// Admin: pick who goes under the hammer next. Mirrors the mock-auction console:
// search (name / country / list no., "/" to focus, Enter = first match), Available /
// Unsold / All, Indian / Overseas / WK, set filter, Next in list (N), random pick,
// any player from the middle of the list, and "Add player" for someone not on the list.

const POOL = (poolData as AuctionPool).players;
const SETS = [...new Map(POOL.map((p) => [p.setNo, setLabel(p)])).entries()].sort((a, b) => a[0] - b[0]);

type Status = 'available' | 'unsold' | 'all';
type Kind = '' | 'in' | 'os' | 'wk';

/** A row in the picker: an official-list player, or one added on the day (unsold list only). */
interface Row {
    id: string;
    name: string;
    sr: number | null;
    role: Role | null;
    os: boolean;
    base: number;
    set: string | null;
    setNo: number | null;
    country: string;
    capped?: PoolPlayer['capped'];
    prev?: string;
}

const fromPool = (p: PoolPlayer): Row => ({
    id: playerId(p.name),
    name: p.name,
    sr: p.sr,
    role: p.role,
    os: p.os,
    base: p.base,
    set: setLabel(p),
    setNo: p.setNo,
    country: p.country,
    capped: p.capped,
    prev: p.prev,
});

const seg = (on: boolean) =>
    cn(
        'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
        on ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
    );

const PickRow = memo(function PickRow({ r, status, onPick }: { r: Row; status?: 'sold' | 'unsold' | 'live'; onPick: (r: Row) => void }) {
    return (
        <li>
            <button
                type="button"
                onClick={() => onPick(r)}
                title={`Put ${r.name} up for auction`}
                className="grid w-full grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-2 px-3 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
            >
                <span className="text-xs tabular-nums text-muted-foreground">{r.sr ?? '+'}</span>
                <span className="min-w-0">
                    <span className="flex items-center gap-1.5 truncate font-semibold">
                        {r.name}
                        {r.os && <Globe2 className="h-3 w-3 shrink-0 text-info" aria-label="Overseas" />}
                        {r.role === 'WK' && <span className="rounded bg-muted px-1 text-[9px] font-bold text-muted-foreground">WK</span>}
                        {status === 'unsold' && <span className="rounded bg-destructive/15 px-1 text-[9px] font-bold uppercase text-destructive">Unsold</span>}
                        {status === 'live' && <span className="rounded bg-primary/20 px-1 text-[9px] font-bold uppercase text-primary">On now</span>}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                        {[r.set, r.country, r.capped ? CAPPED_LABEL[r.capped] : null, r.prev ? `2026 ${r.prev}` : null].filter(Boolean).join(' · ')}
                    </span>
                </span>
                <span className="text-right text-xs font-semibold tabular-nums">{formatLakhs(r.base)}</span>
            </button>
        </li>
    );
});

/** What "Next in list" would bring up, for a Next button elsewhere on the console. */
export interface NextPick {
    label: string;
    go: () => void;
}

export default function PlayerPicker({ state, onNext }: { state: LiveState; onNext?: (next: NextPick | null) => void }) {
    const { results, current } = state;
    const [q, setQ] = useState('');
    const [status, setStatus] = useState<Status>('available');
    const [kind, setKind] = useState<Kind>('');
    const [setNo, setSetNo] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [adding, setAdding] = useState(false);
    const search = useRef<HTMLInputElement>(null);

    const rows = useMemo(() => {
        const pool = POOL.map(fromPool);
        const inPool = new Set(pool.map((r) => r.id));
        // players added on the day who went unsold can be brought back too
        const extra: Row[] = Object.entries(results)
            .filter(([id, r]) => !inPool.has(id) && r.status === 'unsold')
            .map(([id, r]) => ({
                id,
                name: r.name,
                sr: null,
                role: r.role ?? null,
                os: Boolean(r.os),
                base: r.base ?? 0,
                set: r.set ?? null,
                setNo: null,
                country: '',
            }));
        return [...pool, ...extra];
    }, [results]);

    const live = current?.status === 'bidding' ? current.pid : null;
    const statusOf = (r: Row) => (live === r.id ? 'live' : results[r.id]?.status);
    const counts = useMemo(() => {
        let available = 0;
        let unsold = 0;
        for (const r of rows) {
            const s = results[r.id]?.status;
            if (!s) available++;
            else if (s === 'unsold') unsold++;
        }
        return { available, unsold };
    }, [rows, results]);

    // typing stays smooth: the list filters a moment later
    const needle = useDeferredValue(q.trim().toLowerCase());
    const filter = (needle: string) =>
        rows
            .filter((r) => {
                const s = results[r.id]?.status;
                if (status === 'available' ? s : status === 'unsold' ? s !== 'unsold' : s === 'sold') return false;
                if (kind === 'os' ? !r.os : kind === 'in' ? r.os : kind === 'wk' ? r.role !== 'WK' : false) return false;
                if (setNo != null && r.setNo !== setNo) return false;
                if (!needle) return true;
                return (
                    r.name.toLowerCase().includes(needle) ||
                    r.country.toLowerCase().includes(needle) ||
                    String(r.sr) === needle ||
                    r.prev?.toLowerCase() === needle
                );
            })
            .sort((a, b) => (a.sr ?? 1e9) - (b.sr ?? 1e9) || a.name.localeCompare(b.name));
    const list = useMemo(
        () => filter(needle),
        // filter() reads exactly these
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [rows, results, status, kind, setNo, needle]
    );

    // next in auction order within the current list choice (Available/Unsold + set), skipping the one on screen
    const pickable = (r: Row) =>
        r.id !== live && (status === 'unsold' ? results[r.id]?.status === 'unsold' : !results[r.id]) && (setNo == null || r.setNo === setNo);
    const next = rows.filter(pickable).sort((a, b) => (a.sr ?? 1e9) - (b.sr ?? 1e9))[0];

    const bring = async (r: Row | NewPlayer) => {
        const c = current;
        if (
            c &&
            c.status === 'bidding' &&
            !confirm(
                c.n > 0
                    ? `${c.name} still has a live bid (${formatLakhs(c.bid)}). Replace anyway?`
                    : `${c.name} is on screen with no bids. Replace with ${r.name}?`
            )
        )
            return false;
        const prev = results[playerId(r.name)];
        if (prev?.status === 'sold' && !confirm(`${r.name} is already SOLD to ${prev.team} for ${formatLakhs(prev.price)}. Bring up again?`)) return false;
        setBusy(true);
        try {
            await bringPlayer({
                name: r.name,
                role: r.role || null,
                os: r.os,
                base: r.base,
                set: r.set,
            });
            return true;
        } catch (e) {
            toast.error(`Bring up: ${(e as Error).message}`);
            return false;
        } finally {
            setBusy(false);
        }
    };

    const random = (pool: 'available' | 'unsold') => {
        const opts = rows.filter(
            (r) => r.id !== live && (pool === 'unsold' ? results[r.id]?.status === 'unsold' : !results[r.id]) && (setNo == null || r.setNo === setNo)
        );
        if (!opts.length) return toast.info(`No ${pool} players${setNo != null ? ' in this set' : ''}`);
        void bring(opts[Math.floor(Math.random() * opts.length)]);
    };

    // keyboard: "/" search, N = next in list (ignored while typing)
    const latest = useRef({ next, bring, busy });
    useEffect(() => {
        latest.current = { next, bring, busy };
    });

    // Tell the console what "Next" is (by id: bring() is a new function every render)
    const nextLabel = next ? `${next.sr != null ? `#${next.sr} ` : ''}${next.name} · ${formatLakhs(next.base)}` : null;
    useEffect(() => {
        onNext?.(
            nextLabel && !busy
                ? {
                      label: nextLabel,
                      go: () => {
                          const L = latest.current;
                          if (L.next && !L.busy) void L.bring(L.next);
                      },
                  }
                : null
        );
    }, [nextLabel, busy, onNext]);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
            if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')) return;
            if (e.key === '/') {
                e.preventDefault();
                search.current?.focus();
            } else if (e.key.toLowerCase() === 'n' && latest.current.next && !latest.current.busy) {
                void latest.current.bring(latest.current.next);
            }
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, []);

    return (
        <Card>
            <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-semibold">Players</h2>
                    <span className="text-xs text-muted-foreground">
                        {POOL.length - rows.filter((r) => r.sr != null && !results[r.id]).length} of {POOL.length} done · {list.length} shown
                    </span>
                    <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
                        {adding ? <X /> : <Plus />}
                        {adding ? 'Close' : 'Add player'}
                    </Button>
                </div>

                {adding && <AddPlayer busy={busy} onAdd={async (p) => (await bring(p)) && setAdding(false)} />}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <Button size="lg" className="h-auto min-w-0 flex-col items-start gap-0 whitespace-normal py-2 text-left" disabled={!next || busy} onClick={() => next && bring(next)}>
                        <span className="flex items-center gap-2">
                            <SkipForward />
                            Next in list <kbd className="rounded bg-black/20 px-1 text-[10px]">N</kbd>
                        </span>
                        <span className="w-full truncate text-xs font-normal opacity-80">
                            {next
                                ? `${next.sr != null ? `#${next.sr} ` : ''}${next.name} · ${formatLakhs(next.base)}${next.set ? ` · ${next.set}` : ''}`
                                : 'No players left in this list'}
                        </span>
                    </Button>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-1">
                        <Button variant="secondary" size="sm" disabled={busy} onClick={() => random('available')}>
                            <Dices />
                            Random available
                        </Button>
                        <Button variant="secondary" size="sm" disabled={busy || !counts.unsold} onClick={() => random('unsold')}>
                            <Dices />
                            Random unsold ({counts.unsold})
                        </Button>
                    </div>
                </div>

                <Input
                    ref={search}
                    type="search"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={(e) => {
                        // Enter puts the first match up for auction (matched on exactly what is typed,
                        // not the deferred list, which can lag a fast typist by a keystroke)
                        const first = e.key === 'Enter' ? filter(q.trim().toLowerCase())[0] : undefined;
                        if (first && !busy) {
                            e.preventDefault();
                            void bring(first).then((ok) => {
                                if (!ok) return;
                                setQ('');
                                // leave the box so the bid keys (1–0, S, U…) work straight away
                                search.current?.blur();
                            });
                        }
                    }}
                    placeholder="Search name, country, list no. or 2026 team  ( / )"
                    aria-label="Search players"
                />
                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex gap-0.5 rounded-lg bg-muted/50 p-0.5" role="radiogroup" aria-label="Which players">
                        {(
                            [
                                ['available', `Available ${counts.available}`],
                                ['unsold', `Unsold ${counts.unsold}`],
                                ['all', 'All'],
                            ] as const
                        ).map(([v, label]) => (
                            <button key={v} role="radio" aria-checked={status === v} className={seg(status === v)} onClick={() => setStatus(v)}>
                                {label}
                            </button>
                        ))}
                    </div>
                    <div className="flex gap-0.5 rounded-lg bg-muted/50 p-0.5" role="radiogroup" aria-label="Player type">
                        {(
                            [
                                ['', 'All'],
                                ['in', 'Indian'],
                                ['os', 'Overseas'],
                                ['wk', 'WK'],
                            ] as const
                        ).map(([v, label]) => (
                            <button key={v} role="radio" aria-checked={kind === v} className={seg(kind === v)} onClick={() => setKind(v)}>
                                {label}
                            </button>
                        ))}
                    </div>
                    <select
                        aria-label="Set"
                        value={setNo ?? ''}
                        onChange={(e) => setSetNo(e.target.value ? Number(e.target.value) : null)}
                        className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs sm:flex-none"
                    >
                        <option value="">All sets</option>
                        {SETS.map(([n, label]) => (
                            <option key={n} value={n}>
                                {label}
                            </option>
                        ))}
                    </select>
                </div>
                <ul className="max-h-[420px] divide-y divide-border overflow-y-auto rounded-md border border-border">
                    {list.slice(0, 300).map((r) => (
                        <PickRow key={r.id} r={r} status={statusOf(r)} onPick={(x) => void bring(x)} />
                    ))}
                    {!list.length && <li className="p-6 text-center text-sm text-muted-foreground">No players match.</li>}
                </ul>
                <p className="text-[11px] text-muted-foreground">Tap any player to put them up now, in any order.</p>
            </CardContent>
        </Card>
    );
}

/** Someone not on the official list (a late addition, a re-entered name). */
function AddPlayer({ busy, onAdd }: { busy: boolean; onAdd: (p: NewPlayer & { name: string }) => void }) {
    const [name, setName] = useState('');
    const [role, setRole] = useState<Role | ''>('');
    const [os, setOs] = useState(false);
    const [base, setBase] = useState(30);
    const [set, setSet] = useState('');
    const known = POOL.find((p) => playerId(p.name) === playerId(name));
    const label = 'mb-1 block text-[11px] font-medium uppercase tracking-wider text-muted-foreground';
    return (
        <form
            className="space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-3"
            onSubmit={(e) => {
                e.preventDefault();
                if (name.trim())
                    onAdd({
                        name: name.trim(),
                        role: role || null,
                        os,
                        base,
                        set: set.trim() || 'Added player',
                    });
            }}
        >
            <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
                <div>
                    <label className={label} htmlFor="add-name">
                        Name
                    </label>
                    <Input id="add-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Player name" autoFocus />
                    {known && <p className="mt-1 text-xs text-warning">Already on the list as #{known.sr}: pick them from the list instead.</p>}
                </div>
                <div>
                    <label className={label} htmlFor="add-role">
                        Role
                    </label>
                    <select
                        id="add-role"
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
                    <label className={label} htmlFor="add-base">
                        Base price
                    </label>
                    <select
                        id="add-base"
                        value={base}
                        onChange={(e) => setBase(Number(e.target.value))}
                        className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                    >
                        {BASE_PRICES.map((b) => (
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
                    <label className={label} htmlFor="add-set">
                        Set (optional)
                    </label>
                    <Input id="add-set" value={set} onChange={(e) => setSet(e.target.value)} maxLength={40} placeholder="Added player" className="w-44" />
                </div>
                <Button type="submit" className="ml-auto" disabled={busy || !name.trim()}>
                    Put up for auction
                </Button>
            </div>
        </form>
    );
}
