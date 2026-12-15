'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Maximize, Minimize, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PHOTO_SIZE } from '@/lib/photoUploads';
import { cn } from '@/lib/utils';

// 1:1 photo cropper. Drag to move, wheel / pinch / slider to zoom. Exports a
// PHOTO_SIZE square WebP with transparency (PNG where the browser can't encode WebP).
// Transparent areas stay transparent, so cut-outs keep working on the share cards.

interface Props {
    file: File;
    /** player name, for the title */
    title: string;
    /** "AUCTION/cameron-green" */
    target: string;
    onCancel: () => void;
    /** throws a readable Error on failure */
    onSave: (blob: Blob) => Promise<void>;
}

/** Big phone photos are pre-scaled once, so dragging stays smooth and the final downscale is clean. */
const WORK_MAX = 2048;
const OUT = PHOTO_SIZE;

type Src = { img: CanvasImageSource; w: number; h: number; origW: number; origH: number; opaque: boolean };

async function loadSource(file: File): Promise<Src> {
    const url = URL.createObjectURL(file);
    try {
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
        await img.decode();
        const origW = img.naturalWidth;
        const origH = img.naturalHeight;
        let src: CanvasImageSource = img;
        let w = origW;
        let h = origH;
        const k = WORK_MAX / Math.max(w, h);
        if (k < 1) {
            w = Math.round(w * k);
            h = Math.round(h * k);
            try {
                src = await createImageBitmap(img, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
            } catch {
                const c = document.createElement('canvas');
                c.width = w;
                c.height = h;
                const ctx = c.getContext('2d')!;
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(img, 0, 0, w, h);
                src = c;
            }
        }
        // Does it already have a transparent background? (check the four corners)
        const probe = document.createElement('canvas');
        probe.width = 32;
        probe.height = 32;
        const pc = probe.getContext('2d', { willReadFrequently: true })!;
        pc.drawImage(src, 0, 0, 32, 32);
        const a = (x: number, y: number) => pc.getImageData(x, y, 1, 1).data[3];
        const opaque = [a(0, 0), a(31, 0), a(0, 31), a(31, 31)].every((v) => v === 255);
        return { img: src, w, h, origW, origH, opaque };
    } finally {
        URL.revokeObjectURL(url);
    }
}

function toBlob(c: HTMLCanvasElement, type: string, q?: number) {
    return new Promise<Blob | null>((res) => c.toBlob(res, type, q));
}

export default function PhotoCropper({ file, title, target, onCancel, onSave }: Props) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const titleId = useId();
    const [src, setSrc] = useState<Src | null>(null);
    const [loadErr, setLoadErr] = useState<string | null>(null);
    // View, in output pixels: `s` output px per source px, (cx, cy) = source point at the centre
    const [view, setView] = useState({ s: 1, cx: 0, cy: 0 });
    const [dark, setDark] = useState(true);
    const [saving, setSaving] = useState(false);
    const [err, setErr] = useState<string | null>(null);
    const pointers = useRef(new Map<number, { x: number; y: number }>());
    const pinch = useRef<{ d: number; s: number } | null>(null);

    useEffect(() => {
        const d = dialogRef.current;
        if (d && !d.open) d.showModal();
    }, []);

    useEffect(() => {
        let cancelled = false;
        loadSource(file)
            .then((s) => {
                if (cancelled) return;
                setSrc(s);
                setView({ s: OUT / Math.max(s.w, s.h), cx: s.w / 2, cy: s.h / 2 });
            })
            .catch(() => !cancelled && setLoadErr("Can't read this image. Use PNG, JPG or WebP (iPhone HEIC photos: export as JPG first)."));
        return () => {
            cancelled = true;
        };
    }, [file]);

    const fit = src ? OUT / Math.max(src.w, src.h) : 1;
    const fill = src ? OUT / Math.min(src.w, src.h) : 1;
    const sMin = fit * 0.5;
    const sMax = fill * 4;
    const clampS = useCallback((s: number) => Math.min(sMax, Math.max(sMin, s)), [sMin, sMax]);

    // Draw the preview
    useEffect(() => {
        const c = canvasRef.current;
        if (!c || !src) return;
        const css = c.clientWidth || 320;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const px = Math.round(css * dpr);
        if (c.width !== px) c.width = c.height = px;
        const ctx = c.getContext('2d')!;
        const k = px / OUT;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, px, px);
        ctx.imageSmoothingQuality = 'high';
        ctx.setTransform(k * view.s, 0, 0, k * view.s, k * (OUT / 2 - view.s * view.cx), k * (OUT / 2 - view.s * view.cy));
        ctx.drawImage(src.img, 0, 0);
        // Guide: the circle avatars show
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.setLineDash([6 * dpr, 6 * dpr]);
        ctx.lineWidth = 1.5 * dpr;
        ctx.strokeStyle = 'rgba(242,179,61,.85)';
        ctx.beginPath();
        ctx.arc(px / 2, px / 2, px / 2 - dpr, 0, Math.PI * 2);
        ctx.stroke();
    }, [src, view]);

    const zoomTo = useCallback((s: number) => setView((v) => ({ ...v, s: clampS(s) })), [clampS]);

    // Wheel zoom needs a non-passive listener to stop the dialog scrolling
    useEffect(() => {
        const c = canvasRef.current;
        if (!c) return;
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            setView((v) => ({ ...v, s: clampS(v.s * Math.exp(-e.deltaY * 0.0015)) }));
        };
        c.addEventListener('wheel', onWheel, { passive: false });
        return () => c.removeEventListener('wheel', onWheel);
    }, [clampS]);

    const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), s: view.s };
        }
    };
    const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const prev = pointers.current.get(e.pointerId);
        if (!prev) return;
        const now = { x: e.clientX, y: e.clientY };
        pointers.current.set(e.pointerId, now);
        if (pointers.current.size >= 2 && pinch.current) {
            const [a, b] = [...pointers.current.values()];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            const s = clampS((pinch.current.s * d) / (pinch.current.d || 1));
            setView((v) => ({ ...v, s }));
            return;
        }
        // CSS px -> source px
        const css = e.currentTarget.clientWidth || 320;
        setView((v) => {
            const k = (css / OUT) * v.s;
            return { ...v, cx: v.cx - (now.x - prev.x) / k, cy: v.cy - (now.y - prev.y) / k };
        });
    };
    const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
        pointers.current.delete(e.pointerId);
        if (pointers.current.size < 2) pinch.current = null;
    };
    const onKeyDown = (e: React.KeyboardEvent) => {
        const step = 12 / view.s;
        const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
        if (moves[e.key]) {
            e.preventDefault();
            const [dx, dy] = moves[e.key];
            setView((v) => ({ ...v, cx: v.cx + dx, cy: v.cy + dy }));
        } else if (e.key === '+' || e.key === '=') zoomTo(view.s * 1.1);
        else if (e.key === '-') zoomTo(view.s / 1.1);
    };

    const save = async () => {
        if (!src || saving) return;
        setSaving(true);
        setErr(null);
        try {
            const c = document.createElement('canvas');
            c.width = c.height = OUT;
            const ctx = c.getContext('2d')!;
            ctx.imageSmoothingQuality = 'high';
            ctx.setTransform(view.s, 0, 0, view.s, OUT / 2 - view.s * view.cx, OUT / 2 - view.s * view.cy);
            ctx.drawImage(src.img, 0, 0);
            // WebP keeps transparency at a fraction of PNG's size; Safari can't encode it and returns PNG
            let blob = await toBlob(c, 'image/webp', 0.9);
            if (!blob || blob.type !== 'image/webp') blob = await toBlob(c, 'image/png');
            if (!blob) throw new Error('Could not create the image');
            await onSave(blob);
        } catch (e) {
            setErr((e as Error).message || 'Upload failed');
            setSaving(false);
        }
    };

    // Below this the crop is upscaled from fewer than 512 source pixels: looks soft on cards
    const lowRes = src ? OUT / view.s / (src.w / src.origW) < 512 : false;
    const logRange = Math.log(sMax / sMin) || 1;

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={titleId}
            onCancel={(e) => {
                if (saving) e.preventDefault();
            }}
            onClose={onCancel}
            className="m-auto max-h-[calc(100dvh-1rem)] w-[min(94vw,420px)] overscroll-contain rounded-xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-black/70"
        >
            <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
                <div className="min-w-0 flex-1">
                    <h1 id={titleId} className="truncate text-sm font-semibold">
                        {title}
                    </h1>
                    <p className="truncate text-[11px] text-muted-foreground">Saves as {target}</p>
                </div>
                <button
                    type="button"
                    onClick={() => dialogRef.current?.close()}
                    disabled={saving}
                    className="flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
                    aria-label="Cancel"
                >
                    <X className="h-4 w-4" />
                </button>
            </div>

            <div className="space-y-3 p-4">
                {loadErr ? (
                    <p className="py-10 text-center text-sm text-destructive">{loadErr}</p>
                ) : (
                    <>
                        <div
                            className={cn('relative aspect-square w-full overflow-hidden rounded-lg', dark ? 'bg-[#16181d]' : 'photo-checker')}
                        >
                            <canvas
                                ref={canvasRef}
                                tabIndex={0}
                                aria-label="Crop area. Drag or use arrow keys to move, plus and minus to zoom."
                                onPointerDown={onPointerDown}
                                onPointerMove={onPointerMove}
                                onPointerUp={onPointerUp}
                                onPointerCancel={onPointerUp}
                                onKeyDown={onKeyDown}
                                className="absolute inset-0 h-full w-full cursor-grab touch-none focus-visible:outline-2 focus-visible:outline-primary active:cursor-grabbing"
                            />
                            {!src && (
                                <div className="absolute inset-0 flex items-center justify-center">
                                    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                                </div>
                            )}
                        </div>

                        <div className="flex items-center gap-2">
                            <Button type="button" size="sm" variant="secondary" onClick={() => zoomTo(fit)} title="Whole photo inside the square">
                                <Minimize /> Fit
                            </Button>
                            <input
                                type="range"
                                aria-label="Zoom"
                                min={0}
                                max={1000}
                                value={Math.round((Math.log(view.s / sMin) / logRange) * 1000)}
                                onChange={(e) => zoomTo(sMin * Math.exp((Number(e.target.value) / 1000) * logRange))}
                                className="min-w-0 flex-1 accent-primary"
                                disabled={!src}
                            />
                            <Button type="button" size="sm" variant="secondary" onClick={() => zoomTo(fill)} title="Fill the square">
                                <Maximize /> Fill
                            </Button>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            <label className="flex items-center gap-1.5">
                                <input type="checkbox" checked={!dark} onChange={(e) => setDark(!e.target.checked)} />
                                Show transparency
                            </label>
                            {src && (
                                <span>
                                    {src.origW}×{src.origH} → {OUT}×{OUT}
                                </span>
                            )}
                        </div>

                        {src?.opaque && (
                            <p className="flex gap-1.5 text-[11px] text-amber-400">
                                <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                                This photo has a background. A cut-out (transparent PNG, e.g. from remove.bg) looks much better on the cards.
                            </p>
                        )}
                        {lowRes && (
                            <p className="flex gap-1.5 text-[11px] text-amber-400">
                                <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                                Zoomed in past the photo&apos;s resolution: it will look soft. Use a bigger photo if you can.
                            </p>
                        )}
                        {err && <p className="text-xs text-destructive">{err}</p>}
                    </>
                )}
            </div>

            <div className="flex justify-end gap-2 border-t border-border px-4 py-2.5">
                <Button type="button" variant="ghost" onClick={() => dialogRef.current?.close()} disabled={saving}>
                    Cancel
                </Button>
                <Button type="button" onClick={save} disabled={!src || saving} autoFocus>
                    {saving && <Loader2 className="animate-spin" />}
                    {saving ? 'Uploading…' : 'Save photo'}
                </Button>
            </div>
        </dialog>
    );
}
