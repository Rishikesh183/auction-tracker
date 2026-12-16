'use client';

import Image from 'next/image';
import Link from 'next/link';
import trophy from '@/public/images/Trophy_photo.png';
import { ArrowLeftRight, ArrowRight, Gavel, History, Radio, Shirt, Users } from 'lucide-react';
import { useSquads } from '@/lib/useSquads';
import { summarize } from '@/lib/squads';
import { TEAMS, RETENTION_LIVE_AT, AUCTION_2027_AT, AUCTION_2027_OVER_AT } from '@/lib/teams';
import { countdown, useNow } from '@/components/retention';
import { cn } from '@/lib/utils';
import { FollowButton, SocialIcon } from '@/components/FollowUs';
import { SOCIAL_LINKS } from '@/lib/socialLinks';
import AuctionStatsSection from '@/components/AuctionStatsSection';

function Clock({ target, now, className }: { target: Date; now: number | null; className?: string }) {
    if (!now) return <span className={cn('opacity-0', className)}>00:00:00</span>;
    const c = countdown(target, now);
    const pad = (n: number) => String(n).padStart(2, '0');
    return (
        <span className={cn('tabular-nums', className)}>
            {c.d > 0 && `${c.d}d `}
            {pad(c.h)}
            <span className="opacity-50">:</span>
            {pad(c.m)}
            <span className="opacity-50">:</span>
            {pad(c.s)}
        </span>
    );
}

function Badge({ tone, children }: { tone: 'live' | 'success' | 'primary' | 'muted'; children: React.ReactNode }) {
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider',
                tone === 'live' && 'bg-destructive/15 text-destructive',
                tone === 'success' && 'bg-success/15 text-success',
                tone === 'primary' && 'bg-primary/15 text-primary',
                tone === 'muted' && 'bg-muted text-muted-foreground'
            )}
        >
            {tone !== 'muted' && <span className={cn('h-1.5 w-1.5 rounded-full bg-current', tone === 'live' && 'animate-pulse')} />}
            {children}
        </span>
    );
}

const QUICK = [
    { href: '/auction-2027', label: 'Live', Icon: Radio, hot: true },
    { href: '/auction-2027#players', label: 'All Players', Icon: Users },
    { href: '/auction-2027#squads', label: 'Squads', Icon: Shirt },
    { href: '/retention', label: 'Retentions', Icon: ArrowLeftRight },
];

export default function Home() {
    const now = useNow(1000);
    const { players, loading } = useSquads();

    const all = summarize(players);
    const announced = TEAMS.filter((t) => summarize(players.filter((p) => p.team_code === t.code)).announced).length;
    const retentionLive = now !== null && now >= RETENTION_LIVE_AT.getTime();
    const auctionOver = now !== null && now >= AUCTION_2027_OVER_AT.getTime();
    // live wording only on the auction days; afterwards the cards point to the results
    const auctionDay = now !== null && now >= AUCTION_2027_AT.getTime() && !auctionOver;
    const allIn = announced === TEAMS.length;
    const showStats = retentionLive || allIn;

    const stats = [
        { label: 'Retained', value: all.retainedOnly.length, tone: 'text-success' },
        { label: 'Released', value: all.released.length, tone: 'text-destructive' },
        { label: 'Teams in', value: `${announced}/10`, tone: 'text-foreground' },
    ];

    return (
        <div className="relative">
            {/* Hero: trophy photo on the right, fading into the page on the left and bottom */}
            <section className="relative isolate overflow-hidden">
                <div aria-hidden className="hero-photo absolute inset-y-0 right-0 -z-10 w-full sm:w-[65%] lg:w-[min(68%,62rem)]">
                    <Image
                        src={trophy}
                        alt=""
                        fill
                        priority
                        placeholder="blur"
                        sizes="(min-width: 1460px) 992px, (min-width: 1024px) 68vw, (min-width: 640px) 65vw, 100vw"
                        className="object-cover object-[78%_30%] sm:object-[85%_20%] lg:object-[85%_8%]"
                    />
                    {/* fades use the theme background, so they match every theme */}
                    <div className="photo-fade absolute inset-0 bg-linear-to-r from-background via-background/75 to-background/10 sm:via-background/50 sm:to-transparent" />
                    <div className="photo-fade absolute inset-x-0 bottom-0 h-2/5 bg-linear-to-t from-background to-transparent" />
                    <div className="photo-fade absolute inset-x-0 top-0 h-16 bg-linear-to-b from-background/70 to-transparent" />
                </div>

                <div className="mx-auto flex min-h-[340px] max-w-7xl flex-col justify-center px-4 pb-10 pt-8 sm:min-h-[400px] md:min-h-[460px] md:px-8 md:pb-16 md:pt-12">
                <p className="text-xs font-semibold uppercase tracking-[0.3em] text-muted-foreground">IPL 2027</p>
                <h1 className="mt-2 font-display text-6xl font-bold uppercase leading-[0.9] tracking-wide md:text-8xl">
                    {auctionDay ? 'Auction' : 'IPL 2027'} <span className="italic text-primary">Live</span>
                </h1>
                <p className="mt-4 max-w-[17rem] text-foreground/75 sm:max-w-xl md:text-lg">
                    Retentions, releases and the auction, updated live as it happens.
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                    <Link
                        href="/auction-2027"
                        className="group inline-flex items-center gap-3 rounded-xl bg-destructive px-5 py-3 font-semibold text-white shadow-[0_10px_30px_-12px_var(--color-destructive)] transition hover:brightness-110"
                    >
                        <Radio className="h-5 w-5" />
                        {auctionDay ? 'Live Auction' : auctionOver ? 'Auction results' : 'Auction hub'}
                        <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
                    </Link>
                    {!auctionDay && !auctionOver && (
                        <span className="text-sm text-muted-foreground">
                            Starts in <Clock target={AUCTION_2027_AT} now={now} className="font-display text-lg font-bold text-foreground" />
                        </span>
                    )}
                </div>

                </div>
            </section>

            <div className="relative mx-auto max-w-7xl px-4 pb-8 md:px-8">
                {/* Quick links */}
                <div className="grid grid-cols-4 gap-2 sm:gap-3">
                    {QUICK.map(({ href, label, Icon, hot }) => (
                        <Link
                            key={href}
                            href={href}
                            className={cn(
                                'flex flex-col items-center justify-center gap-1.5 rounded-xl border px-1 py-3 text-center text-xs font-semibold transition-colors sm:flex-row sm:gap-2.5 sm:py-4 sm:text-sm',
                                hot && auctionDay
                                    ? 'border-destructive/40 bg-linear-to-b from-destructive/25 to-destructive/5 text-foreground hover:border-destructive/70'
                                    : 'border-border bg-card/80 text-foreground hover:border-input'
                            )}
                        >
                            <Icon className={cn('h-5 w-5', hot && auctionDay ? 'text-destructive' : 'text-muted-foreground')} />
                            {label}
                        </Link>
                    ))}
                </div>

                {/* Final auction numbers (static snapshot) */}
                <AuctionStatsSection />

                <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-5">
                    {/* Retention */}
                    <Link
                        href="/retention"
                        className="group relative flex flex-col overflow-hidden rounded-2xl border border-destructive/25 bg-linear-to-br from-destructive/10 via-card to-card p-6 transition-colors hover:border-destructive/50 lg:col-span-3"
                    >
                        <div className="flex items-center justify-between">
                            {allIn ? (
                                <Badge tone="success">All lists in</Badge>
                            ) : retentionLive ? (
                                <Badge tone="live">Live now</Badge>
                            ) : (
                                <Badge tone="muted">17 Nov · 6:00 PM IST</Badge>
                            )}
                            <span className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors group-hover:border-foreground/40 group-hover:text-foreground">
                                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                            </span>
                        </div>
                        <h2 className="mt-5 font-display text-4xl font-bold uppercase tracking-wide md:text-5xl">Retentions &amp; Releases</h2>
                        <p className="mt-1 text-muted-foreground">Every squad, who stays and who goes back into the pool.</p>
                        <div className="mt-auto pt-8">
                            {showStats ? (
                                <div className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border bg-background/40">
                                    {stats.map((s) => (
                                        <div key={s.label} className="px-4 py-3">
                                            <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{s.label}</div>
                                            <div className={cn('font-display text-3xl font-bold tabular-nums md:text-4xl', s.tone)}>
                                                {loading ? '–' : s.value}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <>
                                    <div className="text-xs uppercase tracking-wider text-muted-foreground">Starts in</div>
                                    <Clock target={RETENTION_LIVE_AT} now={now} className="font-display text-4xl font-bold" />
                                </>
                            )}
                        </div>
                    </Link>

                    {/* Auction 2027 */}
                    <Link
                        href="/auction-2027"
                        className={cn(
                            'group relative flex flex-col overflow-hidden rounded-2xl border p-6 transition-colors lg:col-span-2',
                            auctionDay
                                ? 'border-destructive/40 bg-linear-to-br from-destructive/20 via-card to-card hover:border-destructive/70'
                                : 'border-border bg-card hover:border-input'
                        )}
                    >
                        <Gavel aria-hidden className="pointer-events-none absolute -bottom-6 -right-6 h-40 w-40 -rotate-12 text-foreground/[0.04]" />
                        <div className="flex items-center justify-between">
                            {auctionDay ? (
                                <Badge tone="live">Live today</Badge>
                            ) : auctionOver ? (
                                <Badge tone="success">Completed</Badge>
                            ) : (
                                <Badge tone="primary">Coming soon</Badge>
                            )}
                            <span className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors group-hover:border-foreground/40 group-hover:text-foreground">
                                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                            </span>
                        </div>
                        <h2 className="mt-5 font-display text-4xl font-bold uppercase tracking-wide">IPL 2027 Auction</h2>
                        <p className="mt-1 text-muted-foreground">16 December · live bid by bid</p>
                        <div className="mt-auto pt-8">
                            {auctionDay || auctionOver ? (
                                <span className={cn('inline-flex items-center gap-2 font-semibold', auctionDay ? 'text-destructive' : 'text-primary')}>
                                    {auctionDay ? 'Follow every bid' : 'Every buy, squad and purse'}
                                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                                </span>
                            ) : (
                                <>
                                    <div className="text-xs uppercase tracking-wider text-muted-foreground">Starts in</div>
                                    <Clock target={AUCTION_2027_AT} now={now} className="font-display text-4xl font-bold text-destructive" />
                                </>
                            )}
                        </div>
                    </Link>
                </div>

                {/* Archive */}
                <Link
                    href="/2026"
                    className="group mt-4 flex items-center gap-4 rounded-2xl border border-border bg-card px-5 py-4 transition-colors hover:border-input"
                >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                        <History className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                        <div className="font-semibold">IPL 2026 Auction results</div>
                        <div className="text-sm text-muted-foreground">Last year&apos;s final squads, prices and trends.</div>
                    </div>
                    <ArrowRight className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-foreground" />
                </Link>

                {/* Follow */}
                <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:flex-row sm:items-center">
                    <div>
                        <div className="font-semibold">Follow Cricmawa</div>
                        <div className="text-sm text-muted-foreground">Retention reactions, auction breakdowns and daily cricket updates.</div>
                    </div>
                    <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5">
                            {SOCIAL_LINKS.slice(0, 4).map((l) => (
                                <a
                                    key={l.key}
                                    href={l.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={l.label}
                                    title={l.label}
                                    className="flex h-8 w-8 items-center justify-center rounded-full text-sm text-white opacity-90 transition hover:scale-110 hover:opacity-100"
                                    style={{ background: l.bg }}
                                >
                                    <SocialIcon k={l.key} />
                                </a>
                            ))}
                        </div>
                        <FollowButton label="All links" />
                    </div>
                </div>
            </div>
        </div>
    );
}
