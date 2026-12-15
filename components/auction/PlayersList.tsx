'use client';

import { useEffect, useMemo, useState } from 'react';
import { Globe2, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/Skeletons';
import PlayerAvatar, { photoKeyForName } from '@/components/PlayerAvatar';
import { TeamChip } from '@/components/retention';
import { CAPPED_LABEL, loadAuctionPool, setName, type PoolPlayer } from '@/lib/auctionPool';
import { ROLES, formatLakhs, playerId, type LiveCurrent, type LiveResult, type Role } from '@/lib/auction';
import { cn } from '@/lib/utils';

type StatusFilter = 'all' | 'upcoming' | 'sold' | 'unsold';

const chip = (on: boolean) =>
    cn('rounded-full border px-3 py-1 text-xs font-semibold transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:text-foreground');

/**
 * Every player on the official auction list, with live status (up now / sold / unsold).
 * The list (~50 KB) is fetched the first time this tab opens; status comes from the
 * live state the page already has, so it costs no extra Firebase reads.
 */
export default function PlayersList({ results, current }: { results: Record<string, LiveResult>; current: LiveCurrent | null }) {
    const [pool, setPool] = useState<PoolPlayer[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [q, setQ] = useState('');
    const [role, setRole] = useState<Role | null>(null);
    const [status, setStatus] = useState<StatusFilter>('all');
    const [osOnly, setOsOnly] = useState(false);
    const [cap, setCap] = useState<'C' | 'U' | null>(null);

    useEffect(() => {
        let alive = true;
        loadAuctionPool()
            .then((d) => alive && setPool(d.players))
            .catch(() => alive && setFailed(true));
        return () => {
            alive = false;
        };
    }, []);

    const statusOf = (p: PoolPlayer): 'live' | 'upcoming' | 'sold' | 'unsold' => {
        const id = playerId(p.name);
        if (current?.pid === id && current.status === 'bidding') return 'live';
        const r: LiveResult | undefined = results[id];
        return r?.status ?? 'upcoming';
    };

    const groups = useMemo(() => {
        if (!pool) return [];
        const needle = q.trim().toLowerCase();
        const rows = pool.filter((p) => {
            if (needle && !p.name.toLowerCase().includes(needle) && !p.country.toLowerCase().includes(needle)) return false;
            if (role && p.role !== role) return false;
            if (osOnly && !p.os) return false;
            if (cap && p.capped !== cap) return false;
            if (status !== 'all') {
                const s = statusOf(p);
                const upcoming = s === 'upcoming' || s === 'live';
                if (status === 'upcoming' ? !upcoming : s !== status) return false;
            }
            return true;
        });
        const map = new Map<number, { setNo: number; set: string; players: PoolPlayer[] }>();
        for (const p of rows) {
            const g = map.get(p.setNo) ?? { setNo: p.setNo, set: p.set, players: [] };
            g.players.push(p);
            map.set(p.setNo, g);
        }
        return [...map.values()];
        // statusOf reads results/current
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pool, q, role, osOnly, cap, status, results, current]);

    if (failed) return <p className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">Could not load the player list. Refresh to try again.</p>;
    if (!pool)
        return (
            <div className="flex justify-center rounded-xl border border-border bg-card p-10">
                <Spinner />
            </div>
        );

    const total = groups.reduce((s, g) => s + g.players.length, 0);
    const counts = {
        sold: pool.filter((p) => results[playerId(p.name)]?.status === 'sold').length,
        unsold: pool.filter((p) => results[playerId(p.name)]?.status === 'unsold').length,
    };

    return (
        <div className="rounded-xl border border-border bg-card">
            <div className="space-y-2.5 border-b border-border p-3">
                <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search player or country" className="pl-9" aria-label="Search players" />
                </div>
                <div className="flex flex-wrap gap-1.5">
                    {(
                        [
                            ['all', `All ${pool.length}`],
                            ['upcoming', `Yet to come ${pool.length - counts.sold - counts.unsold}`],
                            ['sold', `Sold ${counts.sold}`],
                            ['unsold', `Unsold ${counts.unsold}`],
                        ] as [StatusFilter, string][]
                    ).map(([v, label]) => (
                        <button key={v} className={chip(status === v)} onClick={() => setStatus(v)}>
                            {label}
                        </button>
                    ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                    <button className={chip(role === null)} onClick={() => setRole(null)}>
                        All roles
                    </button>
                    {ROLES.map((r) => (
                        <button key={r.code} className={chip(role === r.code)} onClick={() => setRole(role === r.code ? null : r.code)}>
                            {r.label}
                        </button>
                    ))}
                    <span className="mx-1 w-px bg-border" />
                    <button className={chip(osOnly)} onClick={() => setOsOnly((v) => !v)}>
                        Overseas
                    </button>
                    <button className={chip(cap === 'C')} onClick={() => setCap(cap === 'C' ? null : 'C')}>
                        Capped
                    </button>
                    <button className={chip(cap === 'U')} onClick={() => setCap(cap === 'U' ? null : 'U')}>
                        Uncapped
                    </button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                    {total} of {pool.length} players · official TATA IPL 2027 auction list, in auction order
                </p>
            </div>

            {groups.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">No players match.</p>}
            {groups.map((g) => (
                <section key={g.setNo}>
                    <h3 className="sticky top-14 z-10 flex items-baseline gap-2 border-b border-border bg-card/95 px-3 py-2 text-xs font-semibold uppercase tracking-wider backdrop-blur">
                        Set {g.setNo} <span className="text-muted-foreground">· {setName(g.set)}</span>
                        <span className="ml-auto font-normal normal-case tracking-normal text-muted-foreground">{g.set}</span>
                    </h3>
                    <ul className="divide-y divide-border">
                        {g.players.map((p) => (
                            <PlayerRow key={p.sr} p={p} status={statusOf(p)} result={results[playerId(p.name)]} />
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    );
}

function PlayerRow({ p, status, result }: { p: PoolPlayer; status: 'live' | 'upcoming' | 'sold' | 'unsold'; result?: LiveResult }) {
    const role = ROLES.find((r) => r.code === p.role)?.label;
    return (
        <li className={cn('flex items-center gap-3 px-3 py-2 [content-visibility:auto] [contain-intrinsic-size:56px]', status === 'live' && 'bg-primary/10')}>
            <span className="w-7 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{p.sr}</span>
            <PlayerAvatar photoKey={photoKeyForName(p.name)} name={p.name} className="h-10 w-10" />
            <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                    {p.name}
                    {p.os && <Globe2 className="ml-1 inline h-3 w-3 text-[#93c5fd]" aria-label="Overseas" />}
                </p>
                <p className="truncate text-[11px] text-muted-foreground">
                    {[p.country, role, CAPPED_LABEL[p.capped], p.age ? `${p.age} yrs` : null].filter(Boolean).join(' · ')}
                    {p.prev && (
                        <>
                            {' · 2026: '}
                            <span className="font-semibold text-foreground/80">{p.prev}</span>
                        </>
                    )}
                </p>
            </div>
            <div className="shrink-0 text-right">
                {status === 'live' ? (
                    <span className="rounded bg-destructive px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">Up now</span>
                ) : status === 'sold' && result ? (
                    <span className="flex items-center gap-1.5">
                        {result.team && <TeamChip code={result.team} />}
                        <span className="text-sm font-semibold tabular-nums text-primary">{formatLakhs(result.price)}</span>
                    </span>
                ) : status === 'unsold' ? (
                    <span className="text-xs font-semibold text-muted-foreground">Unsold</span>
                ) : null}
                <p className="text-[11px] tabular-nums text-muted-foreground">Base {formatLakhs(p.base)}</p>
            </div>
        </li>
    );
}
