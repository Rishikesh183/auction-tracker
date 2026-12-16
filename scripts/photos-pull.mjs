// Copy player photos uploaded from /admin/photos (Supabase Storage bucket "player-photos")
// into public/players/<FOLDER>/<name-slug>.<ext>, then rebuild the photo manifest.
//
//   npm run photos:pull                 download new/changed photos
//   npm run photos:pull -- --dry-run    only show what would change
//   npm run photos:pull -- --dest <dir> write somewhere else (testing); skips the manifest
//
// Downloads are shrunk with photo-shrink.mjs (1024 px max) before they are compared and written;
// the full-size originals stay in the bucket.
//
// Safe to re-run: unchanged files are skipped. A file it would overwrite, or a photo of the
// same player in another format (sanju-samson.png vs .webp: the manifest can only use one),
// is moved to .photo-backup/<time>/<FOLDER>/ first, never deleted. The bucket is left as is.
//
// Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (.env / .env.local).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { shrinkPhoto } from './photo-shrink.mjs';

const BUCKET = 'player-photos';
// Same as PHOTO_FOLDERS in lib/photoUploads.ts
const FOLDERS = ['AUCTION', 'CSK', 'DC', 'GT', 'KKR', 'LSG', 'MI', 'PBKS', 'RCB', 'RR', 'SRH'];
const FILE_RE = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.(webp|png)$/;
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif']);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const destArg = args.includes('--dest') ? args[args.indexOf('--dest') + 1] : null;
const dest = destArg ? path.resolve(destArg) : path.join(root, 'public', 'players');
const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
const backupRoot = path.join(destArg ? dest : root, '.photo-backup', stamp);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
    console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY (put them in .env or .env.local).');
    process.exit(1);
}
const storage = createClient(url, key, { auth: { persistSession: false } }).storage.from(BUCKET);

const rel = (p) => path.relative(root, p).replaceAll('\\', '/');
const moved = [];
function backup(file, folder) {
    const to = path.join(backupRoot, folder, path.basename(file));
    moved.push(`${rel(file)} -> ${rel(to)}`);
    if (dryRun) return;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(file, to);
}

const result = { added: [], replaced: [], unchanged: 0, skipped: [] };

for (const folder of FOLDERS) {
    const { data, error } = await storage.list(folder, { limit: 1000 });
    if (error) {
        if (/not found/i.test(error.message)) {
            console.log('No uploads yet (bucket does not exist).');
            process.exit(0);
        }
        throw new Error(`list ${folder}: ${error.message}`);
    }
    const dir = path.join(dest, folder);
    for (const obj of data ?? []) {
        if (!obj.id) continue; // sub-folder placeholder
        const m = FILE_RE.exec(obj.name);
        if (!m) {
            result.skipped.push(`${folder}/${obj.name}`);
            continue;
        }
        const [, slug] = m;
        const { data: blob, error: dlErr } = await storage.download(`${folder}/${obj.name}`);
        if (dlErr) throw new Error(`download ${folder}/${obj.name}: ${dlErr.message}`);
        const bytes = await shrinkPhoto(Buffer.from(await blob.arrayBuffer()), path.extname(obj.name).toLowerCase());

        const target = path.join(dir, obj.name);
        const existing = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
        // Same player in another format, or a different case of the same name (Windows)
        for (const f of existing) {
            const ext = path.extname(f).toLowerCase();
            if (!IMAGE_EXT.has(ext) || f === obj.name) continue;
            if (path.basename(f, path.extname(f)).toLowerCase() === slug) backup(path.join(dir, f), folder);
        }
        if (existing.includes(obj.name)) {
            if (Buffer.compare(fs.readFileSync(target), bytes) === 0) {
                result.unchanged++;
                continue;
            }
            backup(target, folder);
            result.replaced.push(`${folder}/${obj.name}`);
        } else {
            result.added.push(`${folder}/${obj.name}`);
        }
        if (!dryRun) {
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(target, bytes);
        }
    }
}

const tag = dryRun ? ' (dry run: nothing written)' : '';
console.log(`\nPlayer photos from Supabase${tag}`);
console.log(`  added     ${result.added.length}${result.added.length ? `: ${result.added.join(', ')}` : ''}`);
console.log(`  replaced  ${result.replaced.length}${result.replaced.length ? `: ${result.replaced.join(', ')}` : ''}`);
console.log(`  unchanged ${result.unchanged}`);
if (result.skipped.length) console.log(`  ignored   ${result.skipped.length} (bad file names): ${result.skipped.join(', ')}`);
if (moved.length) console.log(`  backed up ${moved.length}:\n    ${moved.join('\n    ')}`);

if (!dryRun && !destArg && (result.added.length || result.replaced.length || moved.length)) {
    const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'photo-manifest.mjs')], { stdio: 'inherit' });
    if (r.status !== 0) process.exit(r.status ?? 1);
    console.log('\nNext: check the photos, then commit public/players and lib/player-photos.json, and deploy.');
}
