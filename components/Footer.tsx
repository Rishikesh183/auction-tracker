'use client';

import { Gamepad2 } from 'lucide-react';
import { GAME_LINK, SOCIAL_LINKS } from '@/lib/socialLinks';
import { FollowButton, SocialIcon } from './FollowUs';

export default function Footer() {
    return (
        <footer className="mt-16 w-full border-t border-border">
            <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-6 sm:flex-row md:px-8">
                <p className="text-center text-xs text-muted-foreground sm:text-left">
                    © {new Date().getFullYear()} Cricmawa · made by fans, for fans
                </p>

                <div className="flex flex-wrap items-center justify-center gap-3">
                    <a
                        href={GAME_LINK.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 rounded-full border border-primary/50 bg-primary/10 px-3.5 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
                    >
                        <Gamepad2 className="h-4 w-4" />
                        {GAME_LINK.label}
                    </a>
                    <FollowButton />
                    <div className="flex items-center gap-1.5">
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
                </div>
            </div>
        </footer>
    );
}
