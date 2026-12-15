'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowLeftRight, Gavel, Home, Shirt, Trophy } from 'lucide-react';
import { cn } from '@/lib/utils';

const AUCTION = '/auction-2027';

const subscribeHash = (cb: () => void) => {
    window.addEventListener('hashchange', cb);
    return () => window.removeEventListener('hashchange', cb);
};
const readHash = () => window.location.hash;

type Item = { href: string; label: string; Icon: typeof Home; active: (path: string, hash: string) => boolean };

const ITEMS: Item[] = [
    { href: '/', label: 'Home', Icon: Home, active: (p) => p === '/' },
    { href: '/retention', label: 'Retention', Icon: ArrowLeftRight, active: (p) => p.startsWith('/retention') },
    { href: AUCTION, label: 'Auction', Icon: Gavel, active: (p, h) => p.startsWith(AUCTION) && h !== '#squads' },
    { href: `${AUCTION}#squads`, label: 'Squads', Icon: Shirt, active: (p, h) => p.startsWith(AUCTION) && h === '#squads' },
    { href: '/2026', label: '2026', Icon: Trophy, active: (p) => ['/2026', '/live', '/completed', '/team'].some((m) => p.startsWith(m)) },
];

/**
 * Phone-only bottom navigation. On the auction page the Auction / Squads items switch
 * the page's hash tab in place (same as its own tab bar) instead of navigating.
 */
export default function MobileTabBar() {
    const pathname = usePathname() ?? '/';
    const hash = useSyncExternalStore(subscribeHash, readHash, () => '');
    if (pathname.startsWith('/admin')) return null;

    const onAuction = pathname.startsWith(AUCTION);
    const switchTab = (e: React.MouseEvent, href: string) => {
        if (!onAuction || !href.startsWith(AUCTION)) return;
        e.preventDefault();
        const h = href.slice(AUCTION.length);
        if (h) history.pushState(null, '', h);
        else history.replaceState(null, '', window.location.pathname + window.location.search);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        window.scrollTo({ top: 0 });
    };

    return (
        <>
            {/* reserves room so the bar never covers the footer */}
            <div aria-hidden className="h-[calc(4rem+env(safe-area-inset-bottom))] md:hidden" />
            <nav
                aria-label="Main"
                className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/75 md:hidden"
            >
                <ul className="mx-auto grid h-16 max-w-md grid-cols-5">
                    {ITEMS.map(({ href, label, Icon, active }) => {
                        const on = active(pathname, hash);
                        return (
                            <li key={href}>
                                <Link
                                    href={href}
                                    onClick={(e) => switchTab(e, href)}
                                    aria-current={on ? 'page' : undefined}
                                    className={cn(
                                        'relative flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors',
                                        on ? 'text-primary' : 'text-muted-foreground active:text-foreground'
                                    )}
                                >
                                    {on && <span aria-hidden className="absolute inset-x-4 top-0 h-0.5 rounded-b bg-primary" />}
                                    <Icon className="h-5 w-5" strokeWidth={on ? 2.25 : 1.75} />
                                    {label}
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            </nav>
        </>
    );
}
