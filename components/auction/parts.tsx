'use client';

import { useMemo, useState } from 'react';
import { ArrowDownUp, Gavel, Globe2 } from 'lucide-react';
import { TEAMS, getTeam, OVERSEAS_LIMIT, SQUAD_LIMIT } from '@/lib/teams';
import { ROLES, formatLakhs, heldBid, livePurse, sortedResults, type LiveCurrent, type LiveResult, type LiveTeam } from '@/lib/auction';
import type { BidStep } from '@/lib/useAuction';
import PlayerAvatar, { photoKeyForName } from '@/components/PlayerAvatar';
import { TeamChip } from '@/components/retention';
import { cn } from '@/lib/utils';

export const roleLabel = (r?: string | null) => ROLES.find((x) => x.code === r)?.label ?? null;

export function OverseasTag() {
    return (
        <span className="inline-flex items-center gap-1 rounded bg-[#3b82f6]/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-info">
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

/** Mix a colour (hex or var()) with transparent: for tints that work with any accent. */
const tint = (c: string, pct: number) => `color-mix(in oklab, ${c} ${pct}%, transparent)`;

/**
 * Name size by length, so long names shrink instead of splitting mid-word
 * ("RAHMANULL-AH"). Longest word matters most: it is what cannot wrap.
 */
function nameSize(name: string) {
    const longestWord = Math.max(...name.split(/\s+/).map((w) => w.length));
    if (longestWord > 12 || name.length > 22) return 'text-2xl sm:text-3xl md:text-4xl';
    if (longestWord > 9 || name.length > 14) return 'text-[1.75rem] sm:text-4xl md:text-5xl';
    return 'text-3xl sm:text-4xl md:text-5xl';
}

/** The player under the hammer: big, readable from across the room. */
export function CurrentPlayer({ c, trail }: { c: LiveCurrent | null; trail: BidStep[] }) {
    if (!c) {
        return (
            <div className="flex min-h-[220px] items-center justify-center rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center">
                <div className="flex flex-col items-center">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                        <Gavel className="h-6 w-6" />
                    </span>
                    <p className="mt-3 font-display text-2xl font-bold uppercase tracking-wide">Waiting for the next player</p>
                    <p className="mt-1 text-sm text-muted-foreground">Bids appear here the moment they happen.</p>
                </div>
            </div>
        );
    }
    const team = c.team ? getTeam(c.team) : undefined;
    const role = roleLabel(c.role);
    const done = c.status !== 'bidding';
    // sold: the buyer's colour; bidding: the live red; unsold: grey
    const accent = c.status === 'unsold' ? '#8b919a' : (team?.accent ?? 'var(--color-destructive)');

    return (
        <div
            className="relative overflow-hidden rounded-2xl border bg-card"
            style={{
                borderColor: tint(accent, 35),
                backgroundImage: `linear-gradient(105deg, ${tint(accent, 16)}, transparent 50%)`,
                boxShadow: `inset 4px 0 0 ${accent}, 0 24px 60px -36px ${accent}`,
            }}
        >
            <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 p-4 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center sm:gap-x-6 md:p-6">
                <PlayerAvatar
                    photoKey={photoKeyForName(c.name)}
                    name={c.name}
                    className="h-20 w-20 rounded-xl min-[400px]:h-24 min-[400px]:w-24 sm:h-36 sm:w-36"
                />
                <div className="min-w-0 self-center">
                    <div className="flex flex-wrap items-center gap-1.5">
                        {!done && (
                            <span className="inline-flex items-center gap-1 rounded bg-destructive px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                                Live
                            </span>
                        )}
                        {c.set && (
                            <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                                {c.set}
                            </span>
                        )}
                        {c.os && <OverseasTag />}
                    </div>
                    <h2 className={cn('mt-1.5 break-words font-display font-bold uppercase leading-[0.95] tracking-wide', nameSize(c.name))}>
                        {c.name}
                    </h2>
                    {role && <p className="mt-1 text-sm text-muted-foreground">{role}</p>}
                    <p className="mt-1 text-sm text-muted-foreground">
                        Base price <span className="font-semibold text-foreground">{formatLakhs(c.base)}</span>
                    </p>
                </div>
                <div className="col-span-2 flex flex-wrap items-end justify-between gap-x-3 gap-y-2 border-t border-border/70 pt-3 sm:col-span-1 sm:flex-col sm:flex-nowrap sm:items-end sm:justify-center sm:gap-1 sm:border-0 sm:pt-0 sm:text-right">
                    {done ? (
                        <span
                            key={c.status + c.at}
                            className="animate-stamp inline-block -rotate-6 whitespace-nowrap rounded-md border-2 px-2.5 py-0.5 font-display text-lg font-bold uppercase tracking-widest min-[400px]:text-xl md:text-2xl"
                            style={{ borderColor: accent, color: accent, background: tint('var(--color-background)', 70) }}
                        >
                            {c.status === 'sold' ? `Sold${team ? ` · ${team.code}` : ''}` : 'Unsold'}
                        </span>
                    ) : (
                        <span className="whitespace-nowrap text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                            {c.n > 0 ? 'Current bid' : 'Opening at'}
                        </span>
                    )}
                    <div className="ml-auto text-right">
                        <p
                            key={c.bid}
                            className={cn(
                                'animate-stamp whitespace-nowrap font-display text-4xl font-bold tabular-nums leading-none min-[400px]:text-5xl md:text-6xl',
                                c.status === 'unsold' ? 'text-muted-foreground' : 'text-primary'
                            )}
                        >
                            {c.status === 'unsold' ? '—' : formatLakhs(c.n > 0 ? c.bid : c.base)}
                        </p>
                        <div className="mt-2 flex items-center justify-end gap-2">
                            {team ? (
                                <>
                                    <TeamChip code={team.code} className="text-sm" />
                                    <span className="hidden text-sm text-muted-foreground min-[400px]:inline">{team.name}</span>
                                </>
                            ) : (
                                !done && <span className="text-sm text-muted-foreground">No bids yet</span>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {trail.length > 1 && c.status === 'bidding' && (
                <div className="scroll-thin flex gap-1.5 overflow-x-auto border-t border-border/70 px-4 py-2.5 text-xs md:px-6">
                    {/* newest first: on phones the row scrolls, and the latest bid must never be off-screen */}
                    {trail
                        .slice(-8)
                        .reverse()
                        .map((s, i) => (
                        <span
                            key={`${s.bid}-${s.team}`}
                            className={cn('flex shrink-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 tabular-nums', i === 0 ? 'ring-1 ring-primary' : 'opacity-70')}
                        >
                            {s.team && <TeamChip code={s.team} className="px-1 py-0 text-[9px]" />}
                            {formatLakhs(s.bid)}
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
}

/** Purse left, squad size and overseas count for all 10 teams. */
export function TeamPurses({ teams, current, onPick }: { teams: Record<string, LiveTeam>; current?: LiveCurrent | null; onPick?: (code: string) => void }) {
    const active = current?.status === 'bidding' ? current.team : null;
    const seeded = Object.keys(teams).length > 0;
    return (
        <div className="grid grid-cols-5 gap-1 min-[400px]:gap-1.5 sm:gap-2">
            {TEAMS.map((t) => {
                const s = teams[t.code];
                const Box = onPick ? 'button' : 'div';
                const bidding = active === t.code;
                const held = heldBid(t.code, current);
                const purse = livePurse(t.code, s, current);
                return (
                    <Box
                        key={t.code}
                        {...(onPick ? { type: 'button' as const, onClick: () => onPick(t.code) } : {})}
                        title={held && s ? `${formatLakhs(s.purse)} before this bid; ${formatLakhs(held)} is on hold until the hammer` : onPick ? `See the ${t.name} squad` : undefined}
                        className={cn(
                            'relative min-w-0 overflow-hidden rounded-xl border bg-card p-1 text-left transition-colors min-[400px]:p-1.5 sm:p-2.5',
                            bidding ? 'border-primary ring-1 ring-primary' : 'border-border',
                            onPick && 'hover:border-muted-foreground/60'
                        )}
                        style={{
                            borderTopColor: t.accent,
                            borderTopWidth: 2,
                            backgroundImage: `linear-gradient(180deg, ${tint(t.accent, 14)}, transparent 70%)`,
                        }}
                    >
                        <div className="flex items-center justify-between gap-1">
                            <TeamChip code={t.code} className="px-1 text-[10px] sm:px-1.5 sm:text-[11px]" />
                            {bidding && (
                                <span className="hidden text-[10px] font-bold uppercase text-primary sm:inline">Bidding</span>
                            )}
                            {bidding && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary sm:hidden" />}
                        </div>
                        <p
                            className={cn(
                                'mt-1 whitespace-nowrap font-display text-[12px] font-bold tabular-nums leading-tight transition-colors min-[400px]:text-[15px] sm:mt-1.5 sm:text-xl',
                                held > 0 && 'text-primary',
                                purse != null && purse < 0 && 'text-destructive'
                            )}
                        >
                            {seeded && purse != null ? (
                                <>
                                    {/* the ₹ sign drops on the narrowest phones so "47.45 Cr" still fits */}
                                    {purse < 0 && '-'}
                                    <span className="max-[399px]:hidden">₹</span>
                                    {formatLakhs(Math.abs(purse)).slice(1)}
                                </>
                            ) : (
                                '—'
                            )}
                        </p>
                        <p className="text-[9px] leading-tight text-muted-foreground tabular-nums sm:text-[11px]" title="players · overseas">
                            {s ? (
                                <>
                                    {s.n}/{SQUAD_LIMIT}
                                    <span className="opacity-60"> · </span>
                                    {s.os}/{OVERSEAS_LIMIT}
                                    <span className="hidden sm:inline"> OS</span>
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
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b border-border p-2.5 sm:p-3">
                <div className="flex rounded-lg bg-muted/60 p-0.5">
                    {(['sold', 'unsold'] as Tab[]).map((t) => (
                        <button
                            key={t}
                            onClick={() => setTab(t)}
                            aria-pressed={tab === t}
                            className={cn(
                                'rounded-md px-3 py-1 text-sm font-semibold capitalize transition-colors',
                                tab === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                            )}
                        >
                            {t} <span className="tabular-nums opacity-80">({t === 'sold' ? sold.length : unsold.length})</span>
                        </button>
                    ))}
                </div>
                {tab === 'sold' && (
                    <button
                        onClick={() => setByPrice((v) => !v)}
                        className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                        <ArrowDownUp className="h-3.5 w-3.5" />
                        {byPrice ? 'Highest first' : 'Latest first'}
                    </button>
                )}
                <span className="ml-auto text-xs text-muted-foreground">
                    Spent <span className="font-semibold text-foreground">{formatLakhs(spent)}</span>
                </span>
            </div>
            {tab === 'sold' && (
                <div className="flex gap-1 overflow-x-auto border-b border-border px-3 py-2 sm:flex-wrap">
                    <button
                        onClick={() => setTeam(null)}
                        className={cn('shrink-0 rounded px-2 py-0.5 text-[11px] font-bold', !team ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground')}
                    >
                        ALL
                    </button>
                    {TEAMS.map((t) => (
                        <button key={t.code} onClick={() => setTeam(team === t.code ? null : t.code)} className={cn('shrink-0', team && team !== t.code && 'opacity-40')}>
                            <TeamChip code={t.code} />
                        </button>
                    ))}
                </div>
            )}
            <ul className="scroll-thin max-h-[520px] divide-y divide-border overflow-y-auto">
                {rows.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">Nothing yet.</li>}
                {rows.map((r) => (
                    <li key={r.pid} className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/30">
                        <PlayerAvatar photoKey={photoKeyForName(r.name)} name={r.name} className="h-10 w-10" />
                        <div className="min-w-0 flex-1">
                            <p className="line-clamp-2 break-words text-sm font-semibold leading-tight">
                                {r.name}
                                {r.os && <Globe2 className="ml-1 inline h-3 w-3 text-info" aria-label="Overseas" />}
                            </p>
                            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                                {r.status === 'sold' && r.team && <TeamChip code={r.team} className="px-1 py-0 text-[9px] sm:hidden" />}
                                {roleLabel(r.role) ?? ''}
                            </p>
                        </div>
                        {r.status === 'sold' && r.team && <TeamChip code={r.team} className="hidden sm:inline-flex" />}
                        <span
                            className={cn(
                                'shrink-0 whitespace-nowrap text-right font-display text-base font-bold tabular-nums sm:w-20 sm:text-lg',
                                r.status === 'sold' ? 'text-primary' : 'text-sm font-semibold uppercase tracking-wider text-muted-foreground'
                            )}
                        >
                            {r.status === 'sold' ? formatLakhs(r.price) : 'Unsold'}
                        </span>
                        {action?.(r.pid, r)}
                    </li>
                ))}
            </ul>
        </div>
    );
}
