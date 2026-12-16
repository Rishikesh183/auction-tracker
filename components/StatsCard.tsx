'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, Share2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/Skeletons';
import { CARD_SIZE, type CardRatio } from '@/lib/resultCard';
import { auctionStats } from '@/lib/auctionStats';
import { renderStatsCard, statsCardFileName } from '@/lib/statsCard';
import { cn } from '@/lib/utils';

// Home page "Download stats card" popup: same flow as the squad card popup (SquadCard).
// Loaded on first tap (next/dynamic in AuctionStatsSection); everything is drawn in the browser.

const STATS = auctionStats();

const RATIOS: { r: CardRatio; label: string }[] = [
    { r: '1:1', label: 'Post' },
    { r: '9:16', label: 'Story' },
    { r: '16:9', label: 'Wide' },
];

function canShareFile(file: File) {
    try {
        return typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
    } catch {
        return false;
    }
}

export default function StatsCard({ onClose }: { onClose: () => void }) {
    const [ratio, setRatio] = useState<CardRatio>('1:1');
    const [card, setCard] = useState<{ ratio: CardRatio; blob: Blob; url: string } | null>(null);
    // which ratio failed to draw (derived, so switching tab clears it)
    const [failedKey, setFailedKey] = useState<CardRatio | null>(null);
    const closeRef = useRef<HTMLButtonElement>(null);
    const name = 'IPL 2027 Auction in numbers';

    useEffect(() => {
        closeRef.current?.focus();
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    useEffect(() => {
        let alive = true;
        let url: string | null = null;
        renderStatsCard(STATS, ratio)
            .then((blob) => {
                if (!alive) return;
                url = URL.createObjectURL(blob);
                setCard({ ratio, blob, url });
            })
            .catch(() => alive && setFailedKey(ratio));
        return () => {
            alive = false;
            if (url) URL.revokeObjectURL(url);
        };
    }, [ratio]);

    const ready = card && card.ratio === ratio ? card : null;
    const failed = failedKey === ratio;
    const fileName = statsCardFileName(ratio);
    const file = ready ? new File([ready.blob], fileName, { type: 'image/png' }) : null;
    const [w, h] = CARD_SIZE[ratio];

    const download = () => {
        if (!ready) return;
        const a = document.createElement('a');
        a.href = ready.url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
    };
    const share = async () => {
        if (!file) return;
        try {
            await navigator.share({ files: [file], title: name });
        } catch {
            /* cancelled */
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-label={`${name} card`}
                className="flex max-h-full w-full max-w-md flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</p>
                    <Button ref={closeRef} size="icon" variant="ghost" onClick={onClose} aria-label="Close">
                        <X />
                    </Button>
                </div>
                <div className="flex gap-1 rounded-lg bg-muted p-1" role="tablist">
                    {RATIOS.map(({ r, label }) => (
                        <button
                            key={r}
                            role="tab"
                            aria-selected={ratio === r}
                            onClick={() => setRatio(r)}
                            className={cn(
                                'flex-1 rounded-md px-2 py-1.5 text-xs font-semibold transition-colors',
                                ratio === r ? 'bg-background text-foreground shadow' : 'text-muted-foreground hover:text-foreground'
                            )}
                        >
                            {label} <span className="font-normal opacity-70">{r}</span>
                        </button>
                    ))}
                </div>
                <div className="flex min-h-0 flex-1 items-center justify-center">
                    <div
                        className="flex max-h-[58vh] w-full items-center justify-center overflow-hidden rounded-md bg-muted"
                        style={{ aspectRatio: `${w} / ${h}`, maxWidth: `calc(58vh * ${w / h})` }}
                    >
                        {ready ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={ready.url} alt={`${name} ${ratio} card`} className="h-full w-full object-contain" />
                        ) : failed ? (
                            <p className="p-4 text-center text-xs text-muted-foreground">Could not make the card. Try again.</p>
                        ) : (
                            <Spinner />
                        )}
                    </div>
                </div>
                <div className="flex gap-2">
                    <Button className="flex-1" disabled={!ready} onClick={download}>
                        <Download />
                        Download
                    </Button>
                    {file && canShareFile(file) && (
                        <Button className="flex-1" variant="outline" onClick={share}>
                            <Share2 />
                            Share
                        </Button>
                    )}
                </div>
            </div>
        </div>
    );
}
