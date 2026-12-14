'use client';

import { useMemo, useState } from 'react';
import { Globe2 } from 'lucide-react';
import { TEAMS, getTeam, OVERSEAS_LIMIT, SQUAD_LIMIT } from '@/lib/teams';
import { ROLES, formatLakhs, sortedResults, type LiveCurrent, type LiveResult, type LiveTeam } from '@/lib/auction';
import type { BidStep } from '@/lib/useAuction';
import PlayerAvatar, { photoKeyForName } from '@/components/PlayerAvatar';
import { TeamChip } from '@/components/retention';
import { cn } from '@/lib/utils';

export const roleLabel = (r?: string | null) => ROLES.find((x) => x.code === r)?.label ?? null;

export function OverseasTag() {
    return (
        <span className="inline-flex items-center gap-1 rounded bg-[#3b82f6]/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#93c5fd]">
            <Globe2 className="h-3 w-3" />
            Overseas
        </span>
    );
}

export function LiveDot({ on, label }: { on: boolean; label: string }) {
    return (
        <span
            className={cn(
                'inline-flex items-center gap-2 rounded-md px-3 py-1 text-sm font-semibold',
                on ? 'bg-destructive/15 text-destructive' : 'bg-muted text-muted-foreground'
            )}
        >
            <span className="relative flex h-2 w-2">
                {on && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-destructive opacity-70" />}
                <span className={cn('relative inline-flex h-2 w-2 rounded-full', on ? 'bg-destructive' : 'bg-muted-foreground')} />
            </span>
            {label}
        </span>
    );
}

/** The player under the hammer: big, readable from across the room. */
export function CurrentPlayer({ c, trail }: { c: LiveCurrent | null; trail: BidStep[] }) {
    if (!c) {
        return (
            <div className="flex min-h-[260px] items-center justify-center rounded-xl border border-dashed border-border bg-card p-8 text-center">
                <div>
                    <p className="font-display text-2xl font-bold uppercase tracking-wide">Waiting for the next player</p>
                    <p className="mt-1 text-sm text-muted-foreground">Bids appear here the moment they happen.</p>
                </div>
            </div>
        );
    }
    const team = c.team ? getTeam(c.team) : undefined;
    const role = roleLabel(c.role);
    const done = c.status !== 'bidding';

    return (
        <div
            className="relative overflow-hidden rounded-xl border border-border bg-card"
            style={team ? { boxShadow: `inset 4px 0 0 ${team.accent}` } : undefined}
        >
            <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center md:p-6">
                <PlayerAvatar
                    photoKey={photoKeyForName(c.name)}
                    name={c.name}
                    className="h-28 w-28 self-center rounded-xl sm:h-36 sm:w-36 sm:self-auto"
                />
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        {c.set && (
                            <span className="rounded bg-primary/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                                {c.set}
                            </span>
                        )}
                        {role && <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{role}</span>}
                        {c.os && <OverseasTag />}
                    </div>
                    <h2 className="mt-1 font-display text-4xl font-bold uppercase leading-none tracking-wide md:text-5xl">{c.name}</h2>
                    <p className="mt-2 text-sm text-muted-foreground">
                        Base price <span className="font-semibold text-foreground">{formatLakhs(c.base)}</span>
                    </p>
                </div>
                <div className="sm:text-right">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                        {c.status === 'sold' ? 'Sold for' : c.n > 0 ? 'Current bid' : 'Opening at'}
                    </p>
                    <p key={c.bid} className="animate-stamp font-display text-5xl font-bold tabular-nums leading-none text-primary md:text-6xl">
                        {c.status === 'unsold' ? '—' : formatLakhs(c.n > 0 ? c.bid : c.base)}
                    </p>
                    <div className="mt-2 flex items-center gap-2 sm:justify-end">
                        {team ? (
                            <>
                                <TeamChip code={team.code} className="text-sm" />
                                <span className="text-sm text-muted-foreground">{team.name}</span>
                            </>
                        ) : (
                            !done && <span className="text-sm text-muted-foreground">No bids yet</span>
                        )}
                    </div>
                </div>
            </div>

            {trail.length > 1 && c.status === 'bidding' && (
                <div className="flex gap-1.5 overflow-x-auto border-t border-border px-5 py-2.5 text-xs md:px-6">
                    {trail.slice(-8).map((s, i, arr) => (
                        <span
                            key={`${s.bid}-${i}`}
                            className={cn('flex shrink-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 tabular-nums', i === arr.length - 1 && 'ring-1 ring-primary')}
                        >
                            {s.team && <TeamChip code={s.team} className="px-1 py-0 text-[9px]" />}
                            {formatLakhs(s.bid)}
                        </span>
                    ))}
                </div>
            )}

            {done && (
                <div
                    key={c.status + c.at}
                    className="animate-stamp absolute right-4 top-4 rotate-[-6deg] rounded-md border-2 px-3 py-1 font-display text-2xl font-bold uppercase tracking-widest md:text-3xl"
                    style={
                        c.status === 'sold'
                            ? { borderColor: team?.accent ?? '#2fbf71', color: team?.accent ?? '#2fbf71', background: 'rgba(10,11,13,0.85)' }
                            : { borderColor: '#8b919a', color: '#8b919a', background: 'rgba(10,11,13,0.85)' }
                    }
                >
                    {c.status === 'sold' ? `Sold${team ? ` · ${team.code}` : ''}` : 'Unsold'}
                </div>
            )}
        </div>
    );
}

/** Purse left, squad size and overseas count for all 10 teams. */
export function TeamPurses({ teams, active, onPick }: { teams: Record<string, LiveTeam>; active?: string | null; onPick?: (code: string) => void }) {
    const seeded = Object.keys(teams).length > 0;
    return (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {TEAMS.map((t) => {
                const s = teams[t.code];
                const Box = onPick ? 'button' : 'div';
                return (
                    <Box
                        key={t.code}
                        {...(onPick ? { type: 'button' as const, onClick: () => onPick(t.code), title: `See the ${t.name} squad` } : {})}
                        className={cn(
                            'rounded-lg border bg-card p-2.5 text-left transition-colors',
                            active === t.code ? 'border-primary' : 'border-border',
                            onPick && 'hover:border-muted-foreground/60'
                        )}
                        style={{ boxShadow: `inset 0 3px 0 ${t.accent}` }}
                    >
                        <div className="flex items-center justify-between">
                            <TeamChip code={t.code} />
                            {active === t.code && <span className="text-[10px] font-bold uppercase text-primary">Bidding</span>}
                        </div>
                        <p className="mt-1.5 font-display text-xl font-bold tabular-nums">{seeded && s ? formatLakhs(s.purse) : '—'}</p>
                        <p className="text-[11px] text-muted-foreground tabular-nums">
                            {s ? (
                                <>
                                    {s.n}/{SQUAD_LIMIT} players · {s.os}/{OVERSEAS_LIMIT} OS
                                </>
                            ) : (
                                'purse left'
                            )}
                        </p>
                    </Box>
                );
            })}
        </div>
    );
}

type Tab = 'sold' | 'unsold';

/** Everyone sold / unsold so far. */
export function ResultsList({
    results,
    action,
}: {
    results: Record<string, LiveResult>;
    /** Admin: an extra control per row (e.g. revert). */
    action?: (pid: string, r: LiveResult) => React.ReactNode;
}) {
    const [tab, setTab] = useState<Tab>('sold');
    const [team, setTeam] = useState<string | null>(null);
    const [byPrice, setByPrice] = useState(false);

    const all = useMemo(() => sortedResults(results), [results]);
    const sold = all.filter((r) => r.status === 'sold');
    const unsold = all.filter((r) => r.status === 'unsold');
    let rows = (tab === 'sold' ? sold : unsold).filter((r) => !team || r.team === team);
    if (byPrice && tab === 'sold') rows = [...rows].sort((a, b) => (b.price ?? 0) - (a.price ?? 0));
    const spent = sold.reduce((s, r) => s + (r.price ?? 0), 0);

    return (
        <div className="rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
                {(['sold', 'unsold'] as Tab[]).map((t) => (
                    <button
                        key={t}
                        onClick={() => setTab(t)}
                        className={cn(
                            'rounded-md px-3 py-1 text-sm font-semibold capitalize',
                            tab === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'
                        )}
                    >
                        {t} <span className="tabular-nums opacity-80">{t === 'sold' ? sold.length : unsold.length}</span>
                    </button>
                ))}
                {tab === 'sold' && (
                    <button onClick={() => setByPrice((v) => !v)} className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted">
                        {byPrice ? 'Highest first' : 'Latest first'}
                    </button>
                )}
                <span className="ml-auto text-xs text-muted-foreground">
                    Spent <span className="font-semibold text-foreground">{formatLakhs(spent)}</span>
                </span>
            </div>
            {tab === 'sold' && (
                <div className="flex flex-wrap gap-1 border-b border-border px-3 py-2">
                    <button
                        onClick={() => setTeam(null)}
                        className={cn('rounded px-2 py-0.5 text-[11px] font-bold', !team ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground')}
                    >
                        ALL
                    </button>
                    {TEAMS.map((t) => (
                        <button key={t.code} onClick={() => setTeam(team === t.code ? null : t.code)} className={cn(team && team !== t.code && 'opacity-40')}>
                            <TeamChip code={t.code} />
                        </button>
                    ))}
                </div>
            )}
            <ul className="max-h-[520px] divide-y divide-border overflow-y-auto">
                {rows.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">Nothing yet.</li>}
                {rows.map((r) => (
                    <li key={r.pid} className="flex items-center gap-3 px-3 py-2">
                        <PlayerAvatar photoKey={photoKeyForName(r.name)} name={r.name} className="h-9 w-9" />
                        <div className="min-w-0 flex-1">
                            <p className="line-clamp-2 break-words text-sm font-semibold leading-tight">
                                {r.name}
                                {r.os && <Globe2 className="ml-1 inline h-3 w-3 text-[#93c5fd]" aria-label="Overseas" />}
                            </p>
                            <p className="text-[11px] text-muted-foreground">{roleLabel(r.role) ?? ''}</p>
                        </div>
                        {r.status === 'sold' && r.team && <TeamChip code={r.team} />}
                        <span className="shrink-0 text-right font-semibold tabular-nums sm:w-20">{r.status === 'sold' ? formatLakhs(r.price) : 'Unsold'}</span>
                        {action?.(r.pid, r)}
                    </li>
                ))}
            </ul>
        </div>
    );
}
