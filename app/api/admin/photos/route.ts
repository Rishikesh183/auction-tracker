import { NextRequest, NextResponse } from 'next/server';
import { withAdmin } from '@/lib/adminAuth';
import { hasServiceKey, supabaseAdmin } from '@/lib/supabaseAdmin';
import {
    PHOTO_BUCKET,
    PHOTO_EXTS,
    PHOTO_FOLDERS,
    PHOTO_MAX_BYTES,
    isPhotoFolder,
    isPhotoSlug,
    type PhotoExt,
    type UploadedPhoto,
} from '@/lib/photoUploads';

// Admin player-photo uploads (see lib/photoUploads.ts). Private bucket: the live site
// never reads it; `npm run photos:pull` copies the files into public/players.

export const dynamic = 'force-dynamic';

const SIGNED_URL_S = 60 * 60;
const MIN_SIDE = 256;

class BadRequest extends Error {}

let bucketReady: Promise<void> | null = null;
/** Create the bucket on first use, so a fresh project (or prod) needs no manual setup. */
function ensureBucket() {
    bucketReady ??= (async () => {
        const { data } = await supabaseAdmin.storage.getBucket(PHOTO_BUCKET);
        if (data) return;
        const { error } = await supabaseAdmin.storage.createBucket(PHOTO_BUCKET, {
            public: false,
            fileSizeLimit: PHOTO_MAX_BYTES,
            allowedMimeTypes: ['image/webp', 'image/png'],
        });
        if (error && !/already exists/i.test(error.message)) throw error;
    })().catch((e) => {
        bucketReady = null;
        throw e;
    });
    return bucketReady;
}

/** Read the real format and size from the file header; never trust the declared type. */
function sniff(b: Uint8Array): { ext: PhotoExt; w: number; h: number } | null {
    const u32be = (o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    const u24le = (o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
    // PNG: signature + IHDR width/height
    if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
        return { ext: 'png', w: u32be(16), h: u32be(20) };
    }
    // WebP: RIFF....WEBP + VP8X / VP8L / VP8 chunk
    const tag = (o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
    if (b.length > 30 && tag(0) === 'RIFF' && tag(8) === 'WEBP') {
        const chunk = tag(12);
        if (chunk === 'VP8X') return { ext: 'webp', w: u24le(24) + 1, h: u24le(27) + 1 };
        if (chunk === 'VP8L') {
            const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
            return { ext: 'webp', w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
        }
        if (chunk === 'VP8 ') return { ext: 'webp', w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff };
    }
    return null;
}

const objectPath = (folder: string, slug: string, ext: string) => `${folder}/${slug}.${ext}`;

function parsePath(v: unknown) {
    const m = /^([A-Z]+)\/([a-z0-9-]+)\.(webp|png)$/.exec(String(v ?? ''));
    if (!m || !isPhotoFolder(m[1]) || !isPhotoSlug(m[2])) throw new BadRequest('Bad photo path');
    return m[0];
}

async function listUploads(): Promise<UploadedPhoto[]> {
    const lists = await Promise.all(
        PHOTO_FOLDERS.map(async (folder) => {
            const { data, error } = await supabaseAdmin.storage.from(PHOTO_BUCKET).list(folder, { limit: 1000 });
            if (error) throw error;
            return (data ?? []).flatMap((o) => {
                const m = /^([a-z0-9-]+)\.(webp|png)$/.exec(o.name);
                if (!m || !isPhotoSlug(m[1])) return [];
                const meta = (o.metadata ?? {}) as { size?: number };
                return [{ path: objectPath(folder, m[1], m[2]), folder, slug: m[1], ext: m[2] as PhotoExt, size: Number(meta.size) || 0, updatedAt: o.updated_at ?? null, url: null }];
            });
        })
    );
    const items: UploadedPhoto[] = lists.flat();
    if (items.length) {
        const { data } = await supabaseAdmin.storage.from(PHOTO_BUCKET).createSignedUrls(
            items.map((i) => i.path),
            SIGNED_URL_S
        );
        const byPath = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
        for (const i of items) i.url = byPath.get(i.path) ?? null;
    }
    return items;
}

function fail(e: unknown) {
    if (e instanceof BadRequest) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error('photo upload api', e);
    return NextResponse.json({ error: 'Storage error. Try again.' }, { status: 500 });
}

const noService = () => NextResponse.json({ error: 'Server is missing SUPABASE_SERVICE_ROLE_KEY' }, { status: 503 });

export const GET = withAdmin(async () => {
    if (!hasServiceKey) return noService();
    try {
        await ensureBucket();
        return NextResponse.json({ items: await listUploads() }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (e) {
        return fail(e);
    }
});

/** multipart: file (1:1 PNG or WebP), folder (AUCTION or team code), slug (player-name-slug) */
export const POST = withAdmin(async (req: NextRequest) => {
    if (!hasServiceKey) return noService();
    try {
        const form = await req.formData().catch(() => {
            throw new BadRequest('Expected a file upload');
        });
        const file = form.get('file');
        const folder = String(form.get('folder') ?? '');
        const slug = String(form.get('slug') ?? '');
        if (!(file instanceof Blob)) throw new BadRequest('No file');
        if (!isPhotoFolder(folder)) throw new BadRequest('Bad folder');
        if (!isPhotoSlug(slug)) throw new BadRequest('Bad player name');
        if (file.size > PHOTO_MAX_BYTES) throw new BadRequest('File is over 4 MB');

        const bytes = new Uint8Array(await file.arrayBuffer());
        const info = sniff(bytes);
        if (!info) throw new BadRequest('Only PNG or WebP');
        if (info.w !== info.h) throw new BadRequest(`Photo must be square (got ${info.w}×${info.h})`);
        if (info.w < MIN_SIDE) throw new BadRequest(`Photo is too small (${info.w}px, need ${MIN_SIDE}+)`);

        await ensureBucket();
        const path = objectPath(folder, slug, info.ext);
        const bucket = supabaseAdmin.storage.from(PHOTO_BUCKET);
        const { error } = await bucket.upload(path, bytes, {
            contentType: `image/${info.ext}`,
            upsert: true,
            cacheControl: '60',
        });
        if (error) throw error;
        // One photo per player: drop the copy in the other format, if an earlier upload made one
        const others = PHOTO_EXTS.filter((x) => x !== info.ext).map((x) => objectPath(folder, slug, x));
        await bucket.remove(others);

        const { data: signed } = await bucket.createSignedUrl(path, SIGNED_URL_S);
        const item: UploadedPhoto = {
            path,
            folder,
            slug,
            ext: info.ext,
            size: bytes.length,
            updatedAt: new Date().toISOString(),
            url: signed?.signedUrl ?? null,
        };
        return NextResponse.json({ item });
    } catch (e) {
        return fail(e);
    }
});

/** ?path=AUCTION/cameron-green.webp */
export const DELETE = withAdmin(async (req: NextRequest) => {
    if (!hasServiceKey) return noService();
    try {
        const path = parsePath(req.nextUrl.searchParams.get('path'));
        const { error } = await supabaseAdmin.storage.from(PHOTO_BUCKET).remove([path]);
        if (error) throw error;
        return NextResponse.json({ success: true });
    } catch (e) {
        return fail(e);
    }
});
