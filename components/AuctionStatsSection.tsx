'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ArrowRight, BarChart3, ImageDown, TrendingUp, Trophy, Wallet } from 'lucide-react';
import PlayerAvatar, { photoKeyForName } from '@/components/PlayerAvatar';
import { Button } from '@/components/ui/button';
import { auctionStats, formatX } from '@/lib/auctionStats';
import { formatLakhs } from '@/lib/auction';
import { getTeam } from '@/lib/teams';
import { cn } from '@/lib/utils';

// Home page "IPL 2027 Auction in numbers" (after the auction). Static: reads the frozen
// snapshot, so it costs nothing per visit. The share card is drawn in the browser on demand.

const StatsCard = dynamic(() => import('@/components/StatsCard'), { ssr: false });

const STATS = auctionStats();

function TeamChip({ code, className }: { code: string; className?: string }) {
    const t = getTeam(code);
    return (
        <span
            className={cn('inline-flex min-w-11 justify-center rounded px-1.5 py-0.5 text-[11px] font-bold tracking-wide', className)}
            style={{ background: t?.color ?? '#333', color: t?.fg ?? '#fff' }}
        >
            {code}
        </span>
    );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
    return (
        <div className="bg-card px-4 py-3">
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
            <div className={cn('whitespace-nowrap font-display text-2xl font-bold tabular-nums sm:text-3xl md:text-4xl', tone)}>{value}</div>
            {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
        </div>
    );
}

export default function AuctionStatsSection({ className, link = true }: { className?: string; link?: boolean }) {
    const [card, setCard] = useState(false);
    const s = STATS;
    if (!s.sold) return null;
    const maxSpend = s.teams[0]?.spent || 1;
    const jump = s.jumps[0];
    const roleMax = Math.max(...s.roles.map((r) => r.spent), 1);

    return (
        <section aria-labelledby="auction-stats" className={cn('mt-4 overflow-hidden rounded-2xl border border-primary/25 bg-linear-to-br from-primary/10 via-card to-card p-5 md:p-6', className)}>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.25em] text-muted-foreground">
                        <BarChart3 className="h-3.5 w-3.5" />
                        16 December 2026 · Final
                    </p>
                    <h2 id="auction-stats" className="mt-1 font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">
                        Auction <span className="italic text-primary">in numbers</span>
                    </h2>
                </div>
                <Button onClick={() => setCard(true)}>
                    <ImageDown />
                    Download stats card
                </Button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-4">
                <Tile label="Players sold" value={String(s.sold)} tone="text-success" />
                <Tile label="Unsold" value={String(s.unsold)} tone="text-destructive" />
                <Tile label="Total spent" value={formatLakhs(s.spent)} tone="text-primary" />
                <Tile label="Overseas bought" value={String(s.overseasSold)} sub={`${formatLakhs(s.overseasSpent)} spent`} />
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Top buys */}
                <div className="rounded-xl border border-border bg-background/40 p-4">
                    <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
                        <Trophy className="h-4 w-4 text-primary" />
                        Top buys
                    </h3>
                    <ol className="mt-3 space-y-2">
                        {s.topBuys.map((r, i) => (
                            <li key={r.pid} className="flex items-center gap-2 sm:gap-3">
                                <span className="w-4 text-center font-display text-lg font-bold text-muted-foreground">{i + 1}</span>
                                <PlayerAvatar photoKey={photoKeyForName(r.name)} name={r.name} className="h-10 w-10 shrink-0" />
                                <div className="min-w-0 flex-1">
                                    <div className="font-semibold leading-tight sm:truncate">{r.name}</div>
                                    <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                                        <TeamChip code={r.team!} className="shrink-0 sm:hidden" />
                                        <span className="truncate max-sm:hidden">Base {formatLakhs(r.base)}</span>
                                    </div>
                                </div>
                                <TeamChip code={r.team!} className="shrink-0 max-sm:hidden" />
                                <span className="shrink-0 text-right font-display text-lg font-bold tabular-nums text-primary sm:w-24 sm:text-xl">{formatLakhs(r.price)}</span>
                            </li>
                        ))}
                    </ol>
                </div>

                {/* Spend by team */}
                <div className="rounded-xl border border-border bg-background/40 p-4">
                    <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider">
                        <Wallet className="h-4 w-4 text-primary" />
                        Spend by team
                    </h3>
                    <ul className="mt-3 space-y-1.5">
                        {s.teams.map((t) => {
                            const meta = getTeam(t.code);
                            return (
                                <li key={t.code} className="grid grid-cols-[3rem_1fr_auto] items-center gap-2 text-sm">
                                    <TeamChip code={t.code} />
                                    <div className="h-2.5 overflow-hidden rounded-full bg-muted" title={`${t.bought} bought, ${formatLakhs(t.left)} left`}>
                                        <div className="h-full rounded-full" style={{ width: `${Math.max(2, (t.spent / maxSpend) * 100)}%`, background: meta?.accent ?? 'var(--color-primary)' }} />
                                    </div>
                                    <span className="text-right tabular-nums sm:w-36">
                                        <span className="font-semibold">{formatLakhs(t.spent)}</span>
                                        <span className="text-xs text-muted-foreground max-sm:hidden"> · {t.bought} buys</span>
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {jump && (
                    <div className="rounded-xl border border-border bg-background/40 p-4">
                        <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                            <TrendingUp className="h-4 w-4 text-success" />
                            Biggest jump
                        </h3>
                        <div className="mt-2 flex items-center gap-3">
                            <PlayerAvatar photoKey={photoKeyForName(jump.name)} name={jump.name} className="h-12 w-12" />
                            <div className="min-w-0">
                                <div className="truncate font-semibold">{jump.name}</div>
                                <div className="text-sm text-muted-foreground">
                                    {formatLakhs(jump.base)} → <span className="font-semibold text-foreground">{formatLakhs(jump.price)}</span>
                                </div>
                            </div>
                            <span className="ml-auto font-display text-3xl font-bold text-success">{formatX(jump.x)}</span>
                        </div>
                    </div>
                )}
                <div className="rounded-xl border border-border bg-background/40 p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Biggest spender</h3>
                    <div className="mt-2 flex items-center gap-3">
                        <TeamChip code={s.biggestSpender.code} className="px-2 py-1 text-sm" />
                        <div>
                            <div className="font-display text-2xl font-bold">{formatLakhs(s.biggestSpender.spent)}</div>
                            <div className="text-sm text-muted-foreground">
                                {s.biggestSpender.bought} players · {formatLakhs(s.biggestSpender.left)} left
                            </div>
                        </div>
                    </div>
                </div>
                <div className="rounded-xl border border-border bg-background/40 p-4 sm:col-span-2 lg:col-span-1">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Money by role</h3>
                    <ul className="mt-2 space-y-1.5">
                        {s.roles.map((r) => (
                            <li key={r.role} className="grid grid-cols-[6.25rem_1fr_auto] items-center gap-2 text-sm">
                                <span>{r.label}</span>
                                <div className="h-2 overflow-hidden rounded-full bg-muted">
                                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, (r.spent / roleMax) * 100)}%` }} />
                                </div>
                                <span className="tabular-nums">
                                    <span className="font-semibold">{formatLakhs(r.spent)}</span>
                                    <span className="text-xs text-muted-foreground"> · {r.count}</span>
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            </div>

            {link && (
                <Link href="/auction-2027#squads" className="group mt-4 inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline">
                    Every buy, squad and purse
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Link>
            )}

            {card && <StatsCard onClose={() => setCard(false)} />}
        </section>
    );
}
