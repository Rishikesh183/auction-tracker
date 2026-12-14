// Builds lib/auction-pool-2027.json from the official TATA IPL 2027 Auction List
// (282 players, 39 sets, 3 Dec 2026), as extracted in the mock-auction project.
//
//   node scripts/build-auction-pool.mjs [path/to/auction-list-2027.json]
//
// Default source: ../mock-auction/data/source/auction-list-2027.json
// Money in LAKHS (reserve 200 = ₹2 Cr). Order = official auction order (sr).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = process.argv[2] ?? path.resolve(root, '..', 'mock-auction', 'data', 'source', 'auction-list-2027.json');
const { source, players } = JSON.parse(fs.readFileSync(src, 'utf8'));

const ROLE = { BATTER: 'BAT', BOWLER: 'BOWL', 'ALL-ROUNDER': 'AR', WICKETKEEPER: 'WK' };
const CAP = { Capped: 'C', Uncapped: 'U', Associate: 'A' };
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const seen = new Set();
const out = players
    .sort((a, b) => a.sr - b.sr)
    .map((p) => {
        const role = ROLE[p.specialism];
        const capped = CAP[p.status];
        if (!role || !capped || !Number.isFinite(p.reserve)) throw new Error(`bad row ${p.sr} ${p.name}`);
        const id = slug(p.name);
        if (seen.has(id)) throw new Error(`duplicate name ${p.name}: give one a suffix`);
        seen.add(id);
        const row = {
            sr: p.sr,
            name: p.name,
            country: p.country,
            role,
            os: p.country !== 'India',
            capped,
            base: p.reserve,
            setNo: p.setNo,
            set: p.set,
        };
        if (p.age != null) row.age = p.age;
        if (p.bat) row.bat = p.bat;
        if (p.bowl) row.bowl = p.bowl;
        if (p.team2026) row.prev = p.team2026;
        if (p.caps?.ipl) row.ipl = p.caps.ipl;
        return row;
    });

const file = path.join(root, 'lib', 'auction-pool-2027.json');
fs.writeFileSync(file, JSON.stringify({ source, count: out.length, players: out }) + '\n');
console.log(`auction pool: ${out.length} players, ${new Set(out.map((p) => p.set)).size} sets, ${out.filter((p) => p.os).length} overseas -> ${path.relative(root, file)} (${fs.statSync(file).size} bytes)`);
