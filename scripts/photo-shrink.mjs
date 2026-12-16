// Shrink player photos so the site serves less data. The site shows photos at 144 px at most;
// share cards draw them at up to ~800 px, so 1024 px (the upload size) keeps cards sharp; Vercel Pro covers the bandwidth
// (the 1024 px uploads average ~115 KB).
//
//   npm run photos:shrink              shrink public/players/*/*.webp|png wider than 1024 px
//   npm run photos:shrink -- --dry-run only show what would change
//
// Originals are moved to .photo-backup/<time>-shrink/<FOLDER>/ (gitignored), never deleted.
// Photos uploaded from /admin/photos also stay full size in Supabase Storage.
// photos-pull.mjs runs shrinkPhoto() on every download, so a pull compares like with like
// and does not put the big originals back. Safe to re-run: files already 1024 px or smaller
// are left alone, so a photo is never re-encoded twice.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

export const MAX_SIZE = 1024;

/** Resize to MAX_SIZE wide (same format), or return the bytes as they are. */
export async function shrinkPhoto(bytes, ext) {
    const meta = await sharp(bytes).metadata();
    if (!meta.width || meta.width <= MAX_SIZE) return bytes;
    const img = sharp(bytes).resize({ width: MAX_SIZE, withoutEnlargement: true });
    const out = ext === '.png'
        ? await img.png({ compressionLevel: 9, palette: false }).toBuffer()
        : await img.webp({ quality: 78, alphaQuality: 80, effort: 5 }).toBuffer();
    return out.length < bytes.length ? out : bytes;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const playersDir = path.join(root, 'public', 'players');
    const dryRun = process.argv.includes('--dry-run');
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const backupRoot = path.join(root, '.photo-backup', `${stamp}-shrink`);

    let shrunk = 0, kept = 0, before = 0, after = 0;
    for (const folder of fs.readdirSync(playersDir)) {
        const dir = path.join(playersDir, folder);
        if (!fs.statSync(dir).isDirectory()) continue;
        for (const file of fs.readdirSync(dir)) {
            const ext = path.extname(file).toLowerCase();
            if (ext !== '.webp' && ext !== '.png') continue;
            const p = path.join(dir, file);
            const bytes = fs.readFileSync(p);
            const out = await shrinkPhoto(bytes, ext);
            before += bytes.length;
            after += out.length;
            if (out === bytes) { kept++; continue; }
            shrunk++;
            if (dryRun) continue;
            const to = path.join(backupRoot, folder, file);
            fs.mkdirSync(path.dirname(to), { recursive: true });
            fs.copyFileSync(p, to);
            fs.writeFileSync(p, out);
        }
    }
    const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
    console.log(`Player photos${dryRun ? ' (dry run: nothing written)' : ''}`);
    console.log(`  shrunk ${shrunk}, left as is ${kept}`);
    console.log(`  total  ${mb(before)} -> ${mb(after)}`);
    if (shrunk && !dryRun) console.log(`  originals: ${path.relative(root, backupRoot).replaceAll('\\', '/')}/`);
}
