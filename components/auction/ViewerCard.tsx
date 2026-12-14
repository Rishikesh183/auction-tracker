'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, Share2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/Skeletons';
import { CARD_SIZE, cardFileName, renderResultCard, type CardData, type CardRatio } from '@/lib/resultCard';
import { loadAuctionPool } from '@/lib/auctionPool';
import { playerId, type LiveResult } from '@/lib/auction';
import { cn } from '@/lib/utils';

// Viewer "get the card" popup: image only (no caption). Loaded on first tap
// (next/dynamic in AuctionLive), so the live page itself stays as light as before.
// Everything happens in the viewer's browser: no server, no Firebase reads (the
// result is already in the live state), and the card carries the Cricmawa mark.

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

export default function ViewerCard({ result, onClose }: { result: LiveResult; onClose: () => void }) {
    const [ratio, setRatio] = useState<CardRatio>('1:1');
    const [card, setCard] = useState<{ ratio: CardRatio; blob: Blob; url: string } | null>(null);
    const [failed, setFailed] = useState(false);
    const closeRef = useRef<HTMLButtonElement>(null);

    const data: CardData = { name: result.name, status: result.status, team: result.team, price: result.price, base: result.base, role: result.role, os: result.os, set: result.set };

    useEffect(() => {
        closeRef.current?.focus();
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    useEffect(() => {
        let alive = true;
        let url: string | null = null;
        (async () => {
            try {
                // lot number + country from the official list (cached after the first load)
                const pool = await loadAuctionPool().catch(() => null);
                const p = pool?.players.find((x) => playerId(x.name) === playerId(result.name));
                const blob = await renderResultCard({ ...data, lot: p?.sr ?? null, country: p?.country ?? null }, ratio);
                if (!alive) return;
                url = URL.createObjectURL(blob);
                setCard({ ratio, blob, url });
            } catch {
                if (alive) setFailed(true);
            }
        })();
        return () => {
            alive = false;
            if (url) URL.revokeObjectURL(url);
        };
        // re-render only when the ratio or the result itself changes
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ratio, result.name, result.status, result.team, result.price]);

    const ready = card && card.ratio === ratio ? card : null;
    const file = ready ? new File([ready.blob], cardFileName(data, ratio), { type: 'image/png' }) : null;
    const [w, h] = CARD_SIZE[ratio];

    const download = () => {
        if (!ready) return;
        const a = document.createElement('a');
        a.href = ready.url;
        a.download = cardFileName(data, ratio);
        document.body.appendChild(a);
        a.click();
        a.remove();
    };
    const share = async () => {
        if (!file) return;
        try {
            await navigator.share({ files: [file] });
        } catch {
            /* cancelled */
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-label={`${result.name} card`}
                className="flex max-h-full w-full max-w-md flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 truncate text-sm font-semibold">{result.name}</p>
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
                    <div className="flex max-h-[58vh] w-full items-center justify-center overflow-hidden rounded-md bg-muted" style={{ aspectRatio: `${w} / ${h}`, maxWidth: `calc(58vh * ${w / h})` }}>
                        {ready ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={ready.url} alt={`${result.name} ${ratio} card`} className="h-full w-full object-contain" />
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
