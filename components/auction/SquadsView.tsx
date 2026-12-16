'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Gavel, Globe2, ImageDown, Users } from 'lucide-react';
import { Spinner } from '@/components/Skeletons';
import PlayerAvatar, { photoKeyForName } from '@/components/PlayerAvatar';
import { PlayerRow } from '@/components/retention';
import { byOrder, type SquadPlayer } from '@/lib/squads';
import { OVERSEAS_LIMIT, SQUAD_LIMIT, TEAMS } from '@/lib/teams';
import { ROLES, formatLakhs, heldBid, livePurse, sortedResults, type LiveCurrent, type LiveResult, type LiveTeam } from '@/lib/auction';
import type { SquadCardData } from '@/lib/squadCard';
import { cn } from '@/lib/utils';

// card renderer + fonts load on the first tap of "Squad card"
const SquadCard = dynamic(() => import('./SquadCard'), { ssr: false });

// Full IPL 2027 squads: players each team kept at retention (incl. trades) + who they
// bought at this auction. Retentions come from the CDN-cached /api/squads snapshot,
// fetched once when this tab first opens (they don't change during the auction);
// buys come from the live state the page already has. No extra Firebase reads.

let retainedP: Promise<SquadPlayer[]> | null = null;
function loadRetained(): Promise<SquadPlayer[]> {
    retainedP ??= fetch('/api/squads')
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((d: { players: SquadPlayer[] }) => d.players.filter((p) => p.status === 'retained').map((p) => ({ ...p, price: Number(p.price) })));
    retainedP.catch(() => (retainedP = null));
    return retainedP;
}

const roleLabel = (r?: string | null) => ROLES.find((x) => x.code === r)?.label;

export default function SquadsView({
    results,
    teams,
    current,
    team,
    onTeam,
}: {
    results: Record<string, LiveResult>;
    teams: Record<string, LiveTeam>;
    current?: LiveCurrent | null;
    team: string;
    onTeam: (code: string) => void;
}) {
    const [retained, setRetained] = useState<SquadPlayer[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [cardOpen, setCardOpen] = useState(false);

    useEffect(() => {
        let alive = true;
        loadRetained()
            .then((p) => alive && setRetained(p))
            .catch(() => alive && setFailed(true));
        return () => {
            alive = false;
        };
    }, []);

    const bought = useMemo(() => {
        const by: Record<string, (LiveResult & { pid: string })[]> = {};
        for (const r of sortedResults(results)) if (r.status === 'sold' && r.team) (by[r.team] ??= []).push(r);
        for (const k in by) by[k].sort((a, b) => (b.price ?? 0) - (a.price ?? 0));
        return by;
    }, [results]);

    const t = TEAMS.find((x) => x.code === team) ?? TEAMS[0];

    // Phones: the team row scrolls sideways; keep the picked team (e.g. DC, tapped
    // from the purses) in view. Scrolls only the row, never the page.
    const rowRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const row = rowRef.current;
        const chip = row?.querySelector<HTMLElement>('[aria-selected="true"]');
        if (!row || !chip || row.scrollWidth <= row.clientWidth) return;
        row.scrollTo({ left: chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth' });
    }, [t.code]);
    const kept = (retained ?? []).filter((p) => p.team_code === t.code).sort(byOrder);
    const buys = bought[t.code] ?? [];
    const live = teams[t.code];
    // count what's listed (retained + bought) once retentions are in, so the numbers match the list
    const countFor = (code: string) =>
        retained ? retained.filter((p) => p.team_code === code).length + (bought[code]?.length ?? 0) : teams[code]?.n;
    const size = countFor(t.code) ?? 0;
    const os = retained ? kept.filter((p) => p.country).length + buys.filter((b) => b.os).length : (live?.os ?? 0);
    const spent = buys.reduce((s, b) => s + (b.price ?? 0), 0);
    const held = heldBid(t.code, current);
    const purse = livePurse(t.code, live, current);

    // squad card: bought (costliest first) then retained (board order); photo = captain,
    // else the costliest player overall
    const cardData = (): SquadCardData => {
        const cap = kept.find((p) => p.is_captain);
        const byPrice = [
            ...buys.map((b) => ({ name: b.name, lakhs: b.price ?? 0, key: photoKeyForName(b.name) })),
            ...kept.map((p) => ({ name: p.player_name, lakhs: Math.round(p.price * 100), key: p.photo_key ?? photoKeyForName(p.player_name) })),
        ].sort((a, b) => b.lakhs - a.lakhs);
        const keys = [cap ? (cap.photo_key ?? photoKeyForName(cap.player_name)) : null, ...byPrice.map((x) => x.key)].filter((k): k is string => Boolean(k));
        return {
            team: t.code,
            purse: live ? live.purse : null,
            photoKeys: [...new Set(keys)],
            players: [
                ...buys.map((b) => ({ name: b.name, price: b.price ?? 0, os: Boolean(b.os), bought: true, role: b.role ?? null })),
                ...kept.map((p) => ({ name: p.player_name, price: Math.round(p.price * 100), os: Boolean(p.country), captain: p.is_captain })),
            ],
        };
    };

    return (
        <div className="space-y-3">
            <div
                ref={rowRef}
                className="scroll-thin relative flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
                role="tablist"
                aria-label="Team"
            >
                {TEAMS.map((x) => {
                    const on = x.code === t.code;
                    return (
                        <button
                            key={x.code}
                            role="tab"
                            aria-selected={on}
                            onClick={() => onTeam(x.code)}
                            className={cn(
                                'shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-bold tracking-wide transition',
                                on ? 'ring-2 ring-foreground ring-offset-2 ring-offset-background' : 'opacity-70 hover:opacity-100'
                            )}
                            style={
                                on
                                    ? { background: x.color, color: x.fg, borderColor: x.color }
                                    : { background: `color-mix(in oklab, ${x.color} 22%, var(--color-card))`, color: 'var(--color-foreground)', borderColor: `color-mix(in oklab, ${x.accent} 40%, transparent)` }
                            }
                        >
                            {x.code}
                            <span className="ml-1.5 font-semibold tabular-nums opacity-80">{countFor(x.code) ?? ''}</span>
                        </button>
                    );
                })}
            </div>

            <div
                className="relative flex flex-col gap-4 overflow-hidden rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 md:p-5"
                style={{
                    borderColor: `color-mix(in oklab, ${t.accent} 45%, transparent)`,
                    background: `linear-gradient(100deg, color-mix(in oklab, ${t.color} 55%, var(--color-card)), var(--color-card) 75%)`,
                }}
            >
                <div className="relative flex min-w-0 items-center gap-3 md:gap-4">
                    <span
                        className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl font-display text-lg font-bold shadow-lg ring-2 ring-foreground/15 md:h-16 md:w-16 md:text-xl"
                        style={{ background: t.color, color: t.fg }}
                    >
                        {t.code}
                    </span>
                    <div className="min-w-0">
                        <h2 className="font-display text-2xl font-bold uppercase leading-none tracking-wide md:text-4xl">{t.name}</h2>
                        <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-foreground/60">IPL 2027 squad</p>
                        <button
                            type="button"
                            onClick={() => setCardOpen(true)}
                            disabled={!retained}
                            title={retained ? 'Download a share card of this squad' : 'Loading the squad…'}
                            className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-foreground/20 bg-background/40 px-2.5 py-1 text-xs font-semibold transition hover:bg-background/70 disabled:opacity-50"
                        >
                            <ImageDown className="h-3.5 w-3.5" />
                            Squad card
                        </button>
                    </div>
                </div>
                <div className="relative grid grid-cols-3 divide-x divide-foreground/10 border-t border-foreground/10 pt-3 sm:flex sm:border-0 sm:pt-0">
                    <Stat label="Players" value={`${size}/${SQUAD_LIMIT}`} warn={size >= SQUAD_LIMIT} />
                    <Stat label="Overseas" value={`${os}/${OVERSEAS_LIMIT}`} warn={os >= OVERSEAS_LIMIT} />
                    <Stat
                        label="Purse left"
                        value={purse != null ? formatLakhs(purse) : '—'}
                        warn={purse != null && purse < 0}
                        hot={held > 0}
                        note={held > 0 ? `${formatLakhs(held)} on hold` : undefined}
                    />
                </div>
            </div>

            <div className="grid items-start gap-3 md:grid-cols-2">
                <section className="min-w-0 rounded-2xl border border-border bg-card p-2">
                    <Heading icon={<Gavel className="h-4 w-4" />} label="Bought at auction" count={buys.length} extra={buys.length ? `spent ${formatLakhs(spent)}` : undefined} />
                    {buys.length === 0 ? (
                        <p className="px-2 py-6 text-center text-sm text-muted-foreground">No buys yet.</p>
                    ) : (
                        <ul>
                            {buys.map((b) => (
                                <li key={b.pid} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm">
                                    <PlayerAvatar photoKey={photoKeyForName(b.name)} name={b.name} className="h-8 w-8" />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate font-medium">
                                            {b.name}
                                            {b.os && <Globe2 className="ml-1 inline h-3 w-3 text-info" aria-label="Overseas" />}
                                        </span>
                                        <span className="block text-[11px] text-muted-foreground">{roleLabel(b.role) ?? ''}</span>
                                    </span>
                                    <span className="shrink-0 text-right font-display text-base font-bold tabular-nums text-primary">{formatLakhs(b.price)}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
                <section className="min-w-0 rounded-2xl border border-border bg-card p-2">
                    <Heading icon={<Users className="h-4 w-4" />} label="Retained" count={kept.length} />
                    {retained ? (
                        kept.length ? (
                            <ul>
                                {kept.map((p) => (
                                    <PlayerRow key={p.id} p={p} />
                                ))}
                            </ul>
                        ) : (
                            <p className="px-2 py-6 text-center text-sm text-muted-foreground">No retained players.</p>
                        )
                    ) : failed ? (
                        <p className="px-2 py-6 text-center text-sm text-muted-foreground">Could not load retentions. Refresh to try again.</p>
                    ) : (
                        <div className="flex justify-center py-6">
                            <Spinner />
                        </div>
                    )}
                </section>
            </div>
            {cardOpen && retained && <SquadCard data={cardData()} onClose={() => setCardOpen(false)} />}
        </div>
    );
}

function Stat({ label, value, warn, hot, note }: { label: string; value: string; warn?: boolean; hot?: boolean; note?: string }) {
    return (
        <div className="min-w-0 px-3 first:pl-0 last:pr-0 sm:text-right md:px-5">
            <p className="whitespace-nowrap text-[10px] uppercase tracking-wider text-foreground/60">{label}</p>
            <p className={cn('whitespace-nowrap font-display text-xl font-bold tabular-nums md:text-2xl', hot && 'text-primary', warn && 'text-destructive')}>{value}</p>
            {note && <p className="whitespace-nowrap text-[10px] text-foreground/60">{note}</p>}
        </div>
    );
}

function Heading({ icon, label, count, extra }: { icon: React.ReactNode; label: string; count: number; extra?: string }) {
    return (
        <div className="flex items-center gap-2 border-b border-border px-2 pb-2.5 pt-1.5 text-sm font-semibold">
            <span className="text-destructive">{icon}</span>
            {label}
            <span className="tabular-nums text-muted-foreground">{count}</span>
            {extra && <span className="ml-auto text-xs font-normal text-muted-foreground">{extra}</span>}
        </div>
    );
}
