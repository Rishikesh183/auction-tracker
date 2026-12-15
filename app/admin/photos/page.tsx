'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { toast, Toaster } from 'sonner';
import { Check, CloudUpload, ImageOff, RefreshCw, Search, Trash2, Upload } from 'lucide-react';
import AdminGate, { type AdminCtx } from '@/components/AdminGate';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import poolData from '@/lib/auction-pool-2027.json';
import localPhotoMap from '@/lib/player-photos.json';
import type { AuctionPool } from '@/lib/auctionPool';
import type { SquadPlayer } from '@/lib/squads';
import { TEAM_CODES } from '@/lib/teams';
import { PHOTO_FOLDERS, isPhotoFolder, photoSlug, photoTarget, type PhotoFolder, type UploadedPhoto } from '@/lib/photoUploads';
import { cn } from '@/lib/utils';

const PhotoCropper = dynamic(() => import('@/components/admin/PhotoCropper'), { ssr: false });

const LOCAL = localPhotoMap as Record<string, string>;
const DEFAULT_PHOTO = '/players/default.svg';

interface Row {
    /** "AUCTION/cameron-green" */
    key: string;
    folder: PhotoFolder;
    slug: string;
    name: string;
    sub: string;
}

type Group = 'AUCTION' | 'SQUADS' | 'ALL' | PhotoFolder;
type Show = 'missing' | 'uploaded' | 'all';

const POOL_ROWS: Row[] = (poolData as AuctionPool).players.map((p) => {
    const t = photoTarget(p.name, null, 'AUCTION');
    return { key: `${t.folder}/${t.slug}`, ...t, name: p.name, sub: `#${p.sr} · ${p.set} · ${p.country}` };
});

export default function PhotosPage() {
    return <AdminGate>{(ctx) => <Photos ctx={ctx} />}</AdminGate>;
}

function Photos({ ctx }: { ctx: AdminCtx }) {
    const [squadRows, setSquadRows] = useState<Row[]>([]);
    const [uploads, setUploads] = useState<Map<string, UploadedPhoto>>(new Map());
    const [loading, setLoading] = useState(true);
    const [loadErr, setLoadErr] = useState<string | null>(null);
    const [group, setGroup] = useState<Group>('AUCTION');
    const [show, setShow] = useState<Show>('missing');
    const [q, setQ] = useState('');
    const [crop, setCrop] = useState<{ row: Row; file: File } | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const pickFor = useRef<Row | null>(null);
    // "Other player" (not in the pool or squads, e.g. added on auction day)
    const [otherName, setOtherName] = useState('');
    const [otherFolder, setOtherFolder] = useState<PhotoFolder>('AUCTION');

    /** Squads + uploads, fetched together. Pure: returns data, sets no state. */
    const fetchAll = useCallback(async () => {
        const [squads, up] = await Promise.all([
            fetch('/api/squads').then((r) => (r.ok ? r.json() : Promise.reject(new Error('Could not load squads')))),
            fetch('/api/admin/photos', { cache: 'no-store' }).then(async (r) => {
                const j = await r.json().catch(() => ({}));
                if (!r.ok) throw new Error(j.error || `Could not load uploads (${r.status})`);
                return j.items as UploadedPhoto[];
            }),
        ]);
        const rows: Row[] = [];
        const seen = new Set<string>();
        for (const p of (squads.players ?? []) as SquadPlayer[]) {
            if (p.status !== 'retained' || !isPhotoFolder(p.team_code)) continue;
            const t = photoTarget(p.player_name, p.photo_key, p.team_code);
            const key = `${t.folder}/${t.slug}`;
            if (!t.slug || seen.has(key)) continue;
            seen.add(key);
            rows.push({ key, ...t, name: p.player_name, sub: `${p.team_code} · ${p.acquired_via === 'trade' ? 'traded in' : 'retained'}` });
        }
        rows.sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));
        return { rows, uploads: new Map(up.map((i) => [`${i.folder}/${i.slug}`, i])) };
    }, []);

    const apply = useCallback((d: { rows: Row[]; uploads: Map<string, UploadedPhoto> }) => {
        setSquadRows(d.rows);
        setUploads(d.uploads);
        setLoadErr(null);
        setLoading(false);
    }, []);
    const failLoad = useCallback((e: unknown) => {
        setLoadErr((e as Error).message);
        setLoading(false);
    }, []);

    useEffect(() => {
        fetchAll().then(apply, failLoad);
    }, [fetchAll, apply, failLoad]);

    const refresh = () => {
        setLoading(true);
        fetchAll().then(apply, failLoad);
    };

    const status = useCallback(
        (r: Row): 'uploaded' | 'local' | 'missing' => (uploads.has(r.key) ? 'uploaded' : LOCAL[r.key.toLowerCase()] ? 'local' : 'missing'),
        [uploads]
    );

    const inGroup = useMemo(() => {
        if (group === 'AUCTION') return POOL_ROWS;
        if (group === 'SQUADS') return squadRows;
        if (group === 'ALL') return [...POOL_ROWS, ...squadRows];
        return squadRows.filter((r) => r.folder === group);
    }, [group, squadRows]);

    const counts = useMemo(() => {
        const c = { missing: 0, uploaded: 0, local: 0 };
        for (const r of inGroup) c[status(r)]++;
        return c;
    }, [inGroup, status]);

    const rows = useMemo(() => {
        const needle = photoSlug(q);
        return inGroup.filter((r) => {
            const s = status(r);
            if (show === 'missing' && s !== 'missing') return false;
            if (show === 'uploaded' && s !== 'uploaded') return false;
            return !needle || r.slug.includes(needle) || r.folder.toLowerCase() === needle;
        });
    }, [inGroup, show, q, status]);

    const choose = (row: Row) => {
        pickFor.current = row;
        fileRef.current?.click();
    };

    const upload = async (row: Row, blob: Blob) => {
        const fd = new FormData();
        fd.append('file', blob, `${row.slug}.${blob.type === 'image/png' ? 'png' : 'webp'}`);
        fd.append('folder', row.folder);
        fd.append('slug', row.slug);
        const r = await fetch('/api/admin/photos', { method: 'POST', body: fd });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `Upload failed (${r.status})`);
        const item = j.item as UploadedPhoto;
        setUploads((m) => new Map(m).set(row.key, item));
        toast.success(`Saved ${row.name}`, { description: item.path });
        setCrop(null);
    };

    const remove = async (row: Row) => {
        const u = uploads.get(row.key);
        if (!u || !confirm(`Remove the uploaded photo for ${row.name}?`)) return;
        setBusy(row.key);
        try {
            const r = await fetch(`/api/admin/photos?path=${encodeURIComponent(u.path)}`, { method: 'DELETE' });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(j.error || 'Could not remove');
            setUploads((m) => {
                const n = new Map(m);
                n.delete(row.key);
                return n;
            });
            toast.success(`Removed ${row.name}'s upload`);
        } catch (e) {
            toast.error((e as Error).message);
        } finally {
            setBusy(null);
        }
    };

    const otherSlug = photoSlug(otherName);
    const total = POOL_ROWS.length + squadRows.length;
    const done = [...POOL_ROWS, ...squadRows].filter((r) => status(r) !== 'missing').length;

    return (
        <div className="mx-auto max-w-3xl px-3 pb-24 pt-4 sm:px-4">
            <Toaster position="top-right" theme="dark" />
            <header className="mb-4 flex flex-wrap items-center gap-2">
                <div className="mr-auto">
                    <h1 className="text-lg font-bold">Player photos</h1>
                    <p className="text-xs text-muted-foreground">
                        {loading ? 'Loading…' : `${done} of ${total} players have a photo · ${uploads.size} uploaded here`}
                    </p>
                </div>
                <Button variant="ghost" size="sm" onClick={refresh} disabled={loading} title="Load uploads from other admins">
                    <RefreshCw className={cn(loading && 'animate-spin')} /> Refresh
                </Button>
                <Button asChild variant="ghost" size="sm">
                    <Link href="/admin/auction-2027">Auction console</Link>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => ctx.logout()}>
                    Log out
                </Button>
            </header>

            <details className="mb-4 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
                <summary className="cursor-pointer font-semibold text-foreground">How it works</summary>
                <ol className="mt-2 list-decimal space-y-1 pl-4">
                    <li>Find the player (the list starts with auction players that have no photo).</li>
                    <li>
                        Upload a <b>cut-out with a transparent background</b> (e.g. from remove.bg), head and shoulders. JPG works but shows its
                        background on the cards.
                    </li>
                    <li>Drag and zoom inside the square, then Save. It&apos;s saved as a 1024×1024 image named after the player.</li>
                    <li>
                        Uploads don&apos;t go on the site straight away: the owner runs <code>npm run photos:pull</code>, which puts them in the right
                        folders, then deploys.
                    </li>
                </ol>
            </details>

            {loadErr && (
                <p className="mb-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{loadErr}</p>
            )}

            <div className="sticky top-0 z-10 -mx-3 mb-2 space-y-2 border-b border-border bg-background/95 px-3 py-2 backdrop-blur sm:-mx-4 sm:px-4">
                <div className="flex gap-2">
                    <div className="relative min-w-0 flex-1">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={q}
                            onChange={(e) => setQ(e.target.value)}
                            placeholder="Search player"
                            aria-label="Search player"
                            className="pl-8 text-base sm:text-sm"
                        />
                    </div>
                    <select
                        value={group}
                        onChange={(e) => setGroup(e.target.value as Group)}
                        aria-label="Which players"
                        className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                    >
                        <option value="AUCTION">Auction pool</option>
                        <option value="SQUADS">All squads</option>
                        {TEAM_CODES.map((t) => (
                            <option key={t} value={t}>
                                {t} squad
                            </option>
                        ))}
                        <option value="ALL">Everyone</option>
                    </select>
                </div>
                <div className="flex gap-1" role="radiogroup" aria-label="Filter">
                    {(
                        [
                            ['missing', `Missing ${counts.missing}`],
                            ['uploaded', `Uploaded ${counts.uploaded}`],
                            ['all', `All ${inGroup.length}`],
                        ] as const
                    ).map(([v, label]) => (
                        <Button key={v} size="sm" role="radio" aria-checked={show === v} variant={show === v ? 'default' : 'secondary'} onClick={() => setShow(v)}>
                            {label}
                        </Button>
                    ))}
                </div>
            </div>

            <ul className="divide-y divide-border">
                {rows.map((r) => {
                    const s = status(r);
                    const u = uploads.get(r.key);
                    const img = u?.url ?? LOCAL[r.key.toLowerCase()] ?? DEFAULT_PHOTO;
                    return (
                        <li key={r.key} className="flex items-center gap-3 py-2">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={img} alt="" loading="lazy" decoding="async" className="photo-checker h-12 w-12 shrink-0 rounded-full object-cover object-top" />
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold">{r.name}</p>
                                <p className="truncate text-[11px] text-muted-foreground">
                                    {r.sub} · <span className="font-mono">{r.key}</span>
                                </p>
                            </div>
                            <StatusChip s={s} />
                            {u && (
                                <Button size="icon" variant="ghost" onClick={() => remove(r)} disabled={busy === r.key} aria-label={`Remove upload for ${r.name}`}>
                                    <Trash2 />
                                </Button>
                            )}
                            <Button size="sm" variant={s === 'missing' ? 'default' : 'secondary'} onClick={() => choose(r)} className="shrink-0">
                                <Upload /> {s === 'missing' ? 'Upload' : 'Replace'}
                            </Button>
                        </li>
                    );
                })}
                {!loading && rows.length === 0 && (
                    <li className="py-10 text-center text-sm text-muted-foreground">{show === 'missing' ? 'Everyone here has a photo 🎉' : 'No players match.'}</li>
                )}
            </ul>

            <form
                className="mt-6 space-y-2 rounded-lg border border-border bg-card p-3"
                onSubmit={(e) => {
                    e.preventDefault();
                    if (!otherSlug) return;
                    choose({ key: `${otherFolder}/${otherSlug}`, folder: otherFolder, slug: otherSlug, name: otherName.trim(), sub: 'other player' });
                }}
            >
                <p className="text-sm font-semibold">Player not in the list?</p>
                <p className="text-xs text-muted-foreground">E.g. a player added on auction day. Type the name exactly as the auction shows it.</p>
                <div className="flex flex-wrap gap-2">
                    <Input
                        value={otherName}
                        onChange={(e) => setOtherName(e.target.value)}
                        maxLength={60}
                        placeholder="Player name"
                        aria-label="Player name"
                        className="min-w-40 flex-1 text-base sm:text-sm"
                    />
                    <select
                        value={otherFolder}
                        onChange={(e) => setOtherFolder(e.target.value as PhotoFolder)}
                        aria-label="Folder"
                        className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                    >
                        {PHOTO_FOLDERS.map((f) => (
                            <option key={f} value={f}>
                                {f === 'AUCTION' ? 'Auction player' : `${f} squad`}
                            </option>
                        ))}
                    </select>
                    <Button type="submit" disabled={!otherSlug}>
                        <CloudUpload /> Choose photo
                    </Button>
                </div>
                {otherSlug && (
                    <p className="text-[11px] text-muted-foreground">
                        Saves as <span className="font-mono">{`${otherFolder}/${otherSlug}`}</span>
                    </p>
                )}
            </form>

            <input
                ref={fileRef}
                type="file"
                accept="image/png,image/webp,image/jpeg"
                hidden
                onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    const row = pickFor.current;
                    if (!file || !row) return;
                    if (file.size > 25 * 1024 * 1024) {
                        toast.error('That file is over 25 MB');
                        return;
                    }
                    setCrop({ row, file });
                }}
            />

            {crop && (
                <PhotoCropper
                    file={crop.file}
                    title={crop.row.name}
                    target={crop.row.key}
                    onCancel={() => setCrop(null)}
                    onSave={(blob) => upload(crop.row, blob)}
                />
            )}
        </div>
    );
}

function StatusChip({ s }: { s: 'uploaded' | 'local' | 'missing' }) {
    if (s === 'uploaded')
        return (
            <span className="inline-flex shrink-0 items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-sky-300" title="Uploaded, not pulled yet">
                <CloudUpload className="h-3 w-3" /> <span className="max-sm:sr-only">Uploaded</span>
            </span>
        );
    if (s === 'local')
        return (
            <span className="inline-flex shrink-0 items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300" title="Photo is on the site">
                <Check className="h-3 w-3" /> <span className="max-sm:sr-only">On site</span>
            </span>
        );
    return (
        <span className="inline-flex shrink-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold uppercase text-muted-foreground" title="No photo yet">
            <ImageOff className="h-3 w-3" /> <span className="max-sm:sr-only">Missing</span>
        </span>
    );
}
