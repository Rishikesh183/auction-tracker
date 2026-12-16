'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { RETENTION_LIVE_AT } from '@/lib/teams';
import { SOCIAL_LINKS } from '@/lib/socialLinks';
import WatchLiveButton from '@/components/WatchLiveButton';
import { SocialIcon } from '@/components/FollowUs';

const links: { href: string; label: string; match: (p: string) => boolean }[] = [
    { href: '/', label: 'Home', match: (p) => p === '/' },
    { href: '/retention', label: 'Retentions', match: (p) => p.startsWith('/retention') },
    { href: '/auction-2027', label: 'Auction 2027', match: (p) => p.startsWith('/auction-2027') },
    { href: '/2026', label: '2026 Results', match: (p) => ['/2026', '/live', '/completed', '/team'].some((m) => p.startsWith(m)) },
];

export default function SiteHeader() {
    const pathname = usePathname() ?? '/';
    const [retentionLive, setRetentionLive] = useState(false);

    useEffect(() => {
        const check = () => setRetentionLive(Date.now() >= RETENTION_LIVE_AT.getTime());
        check();
        const t = setInterval(check, 30000);
        return () => clearInterval(t);
    }, []);

    return (
        <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
            <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-4 sm:gap-4 md:h-16 md:px-8">
                <Link href="/" className="flex shrink-0 items-center gap-2.5">
                    <span className="font-display text-xl font-bold tracking-wide text-foreground md:text-2xl">CRICMAWA</span>
                    <span aria-hidden className="hidden h-5 w-px bg-border sm:block md:hidden xl:block" />
                    <span className="whitespace-nowrap rounded bg-destructive px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.18em] text-white sm:bg-transparent sm:px-0 sm:text-xs sm:font-medium sm:text-muted-foreground md:hidden xl:inline">
                        IPL Live
                    </span>
                </Link>

                {/* Desktop nav; phones use the bottom tab bar */}
                <nav className="hidden min-w-0 items-center gap-0.5 md:flex lg:gap-1">
                    {links.map((link) => {
                        const active = link.match(pathname);
                        return (
                            <Link
                                key={link.href}
                                href={link.href}
                                aria-current={active ? 'page' : undefined}
                                className={cn(
                                    'flex items-center gap-2 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-sm font-medium transition-colors lg:px-3.5',
                                    active
                                        ? 'border-primary/50 bg-primary/10 text-foreground'
                                        : 'border-transparent text-muted-foreground hover:text-foreground'
                                )}
                            >
                                {link.href === '/retention' && retentionLive && <PingDot />}
                                {link.label}
                            </Link>
                        );
                    })}
                </nav>

                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                    <WatchLiveButton />
                    {/* same brand-coloured icons as the footer */}
                    <div className="hidden items-center gap-1.5 lg:flex">
                        {SOCIAL_LINKS.map((l) => (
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
                    {/* Light theme hidden for now: <ThemeToggle /> (components/ThemeToggle.tsx) */}
                </div>
            </div>
        </header>
    );
}

export function PingDot() {
    return (
        <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-destructive opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-destructive" />
        </span>
    );
}
