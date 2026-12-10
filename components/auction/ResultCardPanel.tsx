'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Copy, Download, Share2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Spinner } from '@/components/Skeletons';
import { CARD_RATIOS, CARD_SIZE, cardFileName, renderResultCard, type CardData, type CardRatio } from '@/lib/resultCard';

interface Rendered {
    blob: Blob;
    url: string;
}

/** Preview height for every ratio, so the three line up. */
const PREVIEW_H = 200;

function download(r: Rendered, name: string) {
    const a = document.createElement('a');
    a.href = r.url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
}

const canCopy = () => typeof window !== 'undefined' && 'ClipboardItem' in window && Boolean(navigator.clipboard?.write);

function canShareFile(file: File) {
    try {
        return typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
    } catch {
        return false;
    }
}

/**
 * Sold / unsold share cards in 16:9, 1:1 and 9:16, rendered in this browser.
 * Mount with a `key` that changes when the result changes, so state starts fresh.
 */
export default function ResultCardPanel({ data, onClose }: { data: CardData; onClose: () => void }) {
    const [cards, setCards] = useState<Partial<Record<CardRatio, Rendered>>>({});
    const [failed, setFailed] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        const made: string[] = [];
        (async () => {
            // one at a time: keeps memory low on a phone (each canvas is up to 8 MB)
            for (const ratio of CARD_RATIOS) {
                try {
                    const blob = await renderResultCard(data, ratio);
                    if (cancelled) return;
                    const url = URL.createObjectURL(blob);
                    made.push(url);
                    setCards((c) => ({ ...c, [ratio]: { blob, url } }));
                } catch (e) {
                    if (!cancelled) setFailed((e as Error).message);
                }
            }
        })();
        return () => {
            cancelled = true;
            made.forEach((u) => URL.revokeObjectURL(u));
        };
        // data is a fresh object each render; the parent remounts us (key) when it really changes
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const all = CARD_RATIOS.every((r) => cards[r]);

    const copy = async (r: Rendered) => {
        try {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': r.blob })]);
            toast.success('Image copied');
        } catch (e) {
            toast.error(`Copy failed: ${(e as Error).message}`);
        }
    };

    const share = async (r: Rendered, ratio: CardRatio) => {
        const file = new File([r.blob], cardFileName(data, ratio), { type: 'image/png' });
        try {
            await navigator.share({ files: [file], title: `${data.name} ${data.status}` });
        } catch (e) {
            if ((e as Error).name !== 'AbortError') toast.error(`Share failed: ${(e as Error).message}`);
        }
    };

    const downloadAll = async () => {
        for (const ratio of CARD_RATIOS) {
            const r = cards[ratio];
            if (!r) continue;
            download(r, cardFileName(data, ratio));
            // browsers drop rapid back-to-back downloads
            await new Promise((res) => setTimeout(res, 350));
        }
    };

    return (
        <Card className="border-primary/40">
            <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold">
                        Result card · {data.name}{' '}
                        <span className={data.status === 'sold' ? 'text-success' : 'text-muted-foreground'}>({data.status})</span>
                    </p>
                    <div className="ml-auto flex gap-2">
                        <Button size="sm" disabled={!all} onClick={downloadAll}>
                            <Download />
                            Download all 3
                        </Button>
                        <Button size="icon" variant="ghost" onClick={onClose} aria-label="Close card">
                            <X />
                        </Button>
                    </div>
                </div>
                {failed && <p className="text-xs text-destructive">Some cards failed: {failed}</p>}
                <div className="flex gap-3 overflow-x-auto pb-1">
                    {CARD_RATIOS.map((ratio) => {
                        const [w, h] = CARD_SIZE[ratio];
                        const r = cards[ratio];
                        const file = r ? new File([r.blob], cardFileName(data, ratio), { type: 'image/png' }) : null;
                        return (
                            <div key={ratio} className="shrink-0 space-y-1.5">
                                <div
                                    className="flex items-center justify-center overflow-hidden rounded-md border border-border bg-muted"
                                    style={{ height: PREVIEW_H, width: (PREVIEW_H * w) / h }}
                                >
                                    {r ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={r.url} alt={`${data.name} ${ratio} card`} className="h-full w-full object-contain" />
                                    ) : (
                                        <Spinner />
                                    )}
                                </div>
                                <div className="flex items-center gap-1">
                                    <span className="mr-auto text-[11px] font-semibold text-muted-foreground">{ratio}</span>
                                    <Button size="icon" variant="ghost" className="h-7 w-7" disabled={!r} title="Download" onClick={() => r && download(r, cardFileName(data, ratio))}>
                                        <Download />
                                    </Button>
                                    {r && canCopy() && (
                                        <Button size="icon" variant="ghost" className="h-7 w-7" title="Copy image" onClick={() => copy(r)}>
                                            <Copy />
                                        </Button>
                                    )}
                                    {r && file && canShareFile(file) && (
                                        <Button size="icon" variant="ghost" className="h-7 w-7" title="Share" onClick={() => share(r, ratio)}>
                                            <Share2 />
                                        </Button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </CardContent>
        </Card>
    );
}
