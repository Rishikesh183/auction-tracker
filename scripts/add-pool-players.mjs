// Appends late additions (scripts/auction-pool-additions-2027.json) to lib/auction-pool-2027.json
// as one extra set, numbered after the official list (sr 283, 284, ...).
//
//   node scripts/add-pool-players.mjs
//
// Also removes the "withdrawn" names and moves the "accelerated" (partial availability)
// players to the last set.
//
// Safe to re-run: names already in the pool are skipped. Run it again after
// scripts/build-auction-pool.mjs, which rebuilds the official 282 only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const poolFile = path.join(root, 'lib', 'auction-pool-2027.json');
const addFile = path.join(root, 'scripts', 'auction-pool-additions-2027.json');
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const pool = JSON.parse(fs.readFileSync(poolFile, 'utf8'));
const add = JSON.parse(fs.readFileSync(addFile, 'utf8'));
const ROLES = new Set(['BAT', 'BOWL', 'AR', 'WK']);
const CAPPED = new Set(['C', 'U', 'A']);

const have = new Set(pool.players.map((p) => slug(p.name)));
// new additions go after everyone except the accelerated-only set (renumbered last, below)
let sr = Math.max(...pool.players.filter((p) => p.set !== add.accelerated?.code).map((p) => p.sr));
const added = [];
for (const p of add.players) {
    if (!ROLES.has(p.role) || !CAPPED.has(p.capped) || !Number.isFinite(p.base)) throw new Error(`bad row ${p.name}`);
    if (have.has(slug(p.name))) continue;
    have.add(slug(p.name));
    const row = {
        sr: ++sr,
        name: p.name,
        country: p.country,
        role: p.role,
        os: p.country !== 'India',
        capped: p.capped,
        base: p.base,
        setNo: add.set.setNo,
        set: add.set.code,
    };
    for (const k of ['age', 'bat', 'bowl', 'prev']) if (p[k] != null) row[k] = p[k];
    pool.players.push(row);
    added.push(`#${row.sr} ${row.name}`);
}

// Withdrawn players: removed from the pool.
const gone = new Set((add.withdrawn ?? []).map(slug));
const before = pool.players.length;
pool.players = pool.players.filter((p) => !gone.has(slug(p.name)));
const removed = before - pool.players.length;

// Partial availability: moved to the last set (accelerated auction only), after everyone else,
// so "Next player" never reaches them in the main rounds. officialSr keeps the BCCI serial.
const moved = [];
if (add.accelerated) {
    const { setNo, code } = add.accelerated;
    sr = Math.max(...pool.players.filter((p) => p.set !== code).map((p) => p.sr));
    for (const a of add.accelerated.players) {
        const p = pool.players.find((x) => slug(x.name) === slug(a.name));
        if (!p) throw new Error(`accelerated player not in pool: ${a.name}`);
        const wasMoved = p.set === code;
        p.officialSr ??= p.sr;
        p.sr = ++sr;
        p.setNo = setNo;
        p.set = code;
        if (a.from) p.availableFrom = a.from;
        if (!wasMoved) moved.push(`${p.name} #${p.officialSr} -> #${p.sr}`);
    }
    pool.players.sort((a, b) => a.sr - b.sr);
}

pool.count = pool.players.length;
if (added.length && !pool.source.includes('late additions')) pool.source += ` + ${add.players.length} late additions (15 Dec 2026)`;
fs.writeFileSync(poolFile, JSON.stringify(pool) + '\n');
console.log(`auction pool: ${pool.count} players; added ${added.length}${added.length ? `: ${added.join(', ')}` : ' (all present)'}`);
console.log(`  withdrawn removed: ${removed}; moved to accelerated set: ${moved.length ? moved.join(', ') : 0}`);
