'use client';

import { useEffect, useMemo, useState } from 'react';
import { Globe2 } from 'lucide-react';
import { Spinner } from '@/components/Skeletons';
import PlayerAvatar, { photoKeyForName } from '@/components/PlayerAvatar';
import { PlayerRow } from '@/components/retention';
import { byOrder, type SquadPlayer } from '@/lib/squads';
import { OVERSEAS_LIMIT, SQUAD_LIMIT, TEAMS } from '@/lib/teams';
import { ROLES, formatLakhs, sortedResults, type LiveResult, type LiveTeam } from '@/lib/auction';
import { cn } from '@/lib/utils';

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
    team,
    onTeam,
}: {
    results: Record<string, LiveResult>;
    teams: Record<string, LiveTeam>;
    team: string;
    onTeam: (code: string) => void;
}) {
    const [retained, setRetained] = useState<SquadPlayer[] | null>(null);
    const [failed, setFailed] = useState(false);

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
    const kept = (retained ?? []).filter((p) => p.team_code === t.code).sort(byOrder);
    const buys = bought[t.code] ?? [];
    const live = teams[t.code];
    // count what's listed (retained + bought) once retentions are in, so the numbers match the list
    const countFor = (code: string) =>
        retained ? retained.filter((p) => p.team_code === code).length + (bought[code]?.length ?? 0) : teams[code]?.n;
    const size = countFor(t.code) ?? 0;
    const os = retained ? kept.filter((p) => p.country).length + buys.filter((b) => b.os).length : (live?.os ?? 0);
    const spent = buys.reduce((s, b) => s + (b.price ?? 0), 0);

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Team">
                {TEAMS.map((x) => (
                    <button
                        key={x.code}
                        role="tab"
                        aria-selected={x.code === t.code}
                        onClick={() => onTeam(x.code)}
                        className={cn(
                            'rounded-md px-2.5 py-1.5 text-xs font-bold tracking-wide transition',
                            x.code === t.code ? 'ring-2 ring-white ring-offset-2 ring-offset-background' : 'opacity-60 hover:opacity-100'
                        )}
                        style={{ background: x.color, color: x.fg }}
                    >
                        {x.code}
                        <span className="ml-1.5 font-semibold tabular-nums opacity-80">{countFor(x.code) ?? ''}</span>
                    </button>
                ))}
            </div>

            <div className="overflow-hidden rounded-xl border border-border bg-card">
                <div className="flex flex-wrap items-end gap-x-6 gap-y-2 p-4" style={{ background: `linear-gradient(90deg, ${t.color}40, transparent 70%)`, boxShadow: `inset 4px 0 0 ${t.accent}` }}>
                    <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">IPL 2027 squad</p>
                        <h2 className="font-display text-2xl font-bold uppercase tracking-wide md:text-3xl">{t.name}</h2>
                    </div>
                    <Stat label="Players" value={`${size}/${SQUAD_LIMIT}`} warn={size >= SQUAD_LIMIT} />
                    <Stat label="Overseas" value={`${os}/${OVERSEAS_LIMIT}`} warn={os >= OVERSEAS_LIMIT} />
                    <Stat label="Purse left" value={live ? formatLakhs(live.purse) : '—'} />
                </div>

                <div className="grid gap-px bg-border md:grid-cols-2">
                    <section className="bg-card p-2">
                        <Heading label="Bought at auction" count={buys.length} extra={buys.length ? `spent ${formatLakhs(spent)}` : undefined} />
                        {buys.length === 0 ? (
                            <p className="px-2 py-6 text-center text-sm text-muted-foreground">No buys yet.</p>
                        ) : (
                            <ul>
                                {buys.map((b) => (
                                    <li key={b.pid} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm">
                                        <PlayerAvatar photoKey={photoKeyForName(b.name)} name={b.name} className="h-7 w-7" />
                                        <span className="min-w-0 flex-1 truncate">
                                            {b.name}
                                            {b.os && <Globe2 className="ml-1 inline h-3 w-3 text-[#93c5fd]" aria-label="Overseas" />}
                                        </span>
                                        <span className="shrink-0 text-[10px] text-muted-foreground">{roleLabel(b.role) ?? ''}</span>
                                        <span className="w-16 shrink-0 text-right font-semibold tabular-nums text-primary">{formatLakhs(b.price)}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                    <section className="bg-card p-2">
                        <Heading label="Retained" count={kept.length} />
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
            </div>
        </div>
    );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
    return (
        <div className="text-right">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
            <p className={cn('font-display text-xl font-bold tabular-nums', warn && 'text-destructive')}>{value}</p>
        </div>
    );
}

function Heading({ label, count, extra }: { label: string; count: number; extra?: string }) {
    return (
        <div className="flex items-center gap-2 px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">
            {label}
            <span className="tabular-nums">{count}</span>
            {extra && <span className="ml-auto normal-case tracking-normal">{extra}</span>}
        </div>
    );
}
