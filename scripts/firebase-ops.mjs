// Firebase admin tasks with the service account in .env (no `firebase login` needed).
//
//   npm run fb -- rules      deploy database.rules.json
//   npm run fb -- anon       enable Anonymous sign-in (chat)
//   npm run fb -- seed       live/teams + live/meta from Supabase (purse, retained squad, overseas)
//   npm run fb -- status     print what is in live/ and compare teams with Supabase
//   npm run fb -- snapshot   freeze live/results + live/teams into lib/auction-2027-final.json (after the auction)
//   npm run fb -- reset      clear live/current, live/results, chat, rate (after tests), keeps teams/meta
//
// Uses the admin credential: it bypasses the security rules. Double-check before running on auction day.
import fs from 'node:fs';
import { createSign } from 'node:crypto';

const env = (k) => {
    const v = process.env[k];
    if (!v) throw new Error(`${k} is not set (.env)`);
    return v;
};
const DB = env('NEXT_PUBLIC_FIREBASE_DATABASE_URL').replace(/\/$/, '');
const PROJECT = env('NEXT_PUBLIC_FIREBASE_PROJECT_ID');
const SEASON = 2027;
const TEAMS = ['CSK', 'MI', 'KKR', 'SRH', 'GT', 'RR', 'PBKS', 'LSG', 'RCB', 'DC'];

async function accessToken() {
    const email = env('FIREBASE_CLIENT_EMAIL');
    const key = env('FIREBASE_PRIVATE_KEY').replace(/\\n/g, '\n');
    const now = Math.floor(Date.now() / 1000);
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
        iss: email,
        scope: [
            'https://www.googleapis.com/auth/firebase.database',
            'https://www.googleapis.com/auth/userinfo.email',
            'https://www.googleapis.com/auth/cloud-platform',
        ].join(' '),
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
    })}`;
    const jwt = `${body}.${createSign('RSA-SHA256').update(body).sign(key).toString('base64url')}`;
    const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
    });
    const d = await r.json();
    if (!r.ok) throw new Error(`token: ${JSON.stringify(d)}`);
    return d.access_token;
}

async function rtdb(token, method, path, body) {
    const r = await fetch(`${DB}/${path}.json`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text}`);
    return text ? JSON.parse(text) : null;
}

async function supabase(path) {
    const url = env('NEXT_PUBLIC_SUPABASE_URL');
    const key = env('SUPABASE_SERVICE_ROLE_KEY');
    const r = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    const d = await r.json();
    if (!r.ok) throw new Error(`supabase ${path}: ${JSON.stringify(d)}`);
    return d;
}

/** Same numbers as the console's "Seed from retention". */
async function teamsFromSupabase() {
    const [players, teams] = await Promise.all([
        supabase(`squad_players?season=eq.${SEASON}&select=team_code,status,country&limit=2000`),
        supabase(`season_teams?season=eq.${SEASON}&select=team_code,purse`),
    ]);
    const out = {};
    const missing = [];
    for (const code of TEAMS) {
        const kept = players.filter((p) => p.team_code === code && p.status === 'retained');
        const row = teams.find((t) => t.team_code === code);
        if (row?.purse == null) missing.push(code);
        out[code] = {
            purse: row?.purse == null ? 0 : Math.round(Number(row.purse) * 100),
            n: kept.length,
            os: kept.filter((p) => p.country).length,
        };
    }
    return { teams: out, missing };
}

const fmt = (l) => (l < 100 ? `₹${l} L` : `₹${(l / 100).toFixed(2).replace(/\.?0+$/, '')} Cr`);

function table(a, b) {
    const rows = TEAMS.map((c) => {
        const x = a?.[c];
        const y = b?.[c];
        const same = x && y && x.purse === y.purse && x.n === y.n && x.os === y.os;
        return `${c.padEnd(5)} ${x ? `${fmt(x.purse).padStart(10)} ${String(x.n).padStart(3)} pl ${String(x.os).padStart(2)} os` : '        —           '}   ${
            y ? `${fmt(y.purse).padStart(10)} ${String(y.n).padStart(3)} pl ${String(y.os).padStart(2)} os` : '        —'
        }   ${b ? (same ? 'same' : 'DIFF') : ''}`;
    });
    return ['team       Firebase live/teams      Supabase (retention)', ...rows].join('\n');
}

const cmd = process.argv[2];
const token = await accessToken();

if (cmd === 'rules') {
    const rules = fs.readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8');
    await rtdb(token, 'PUT', '.settings/rules', rules);
    console.log('rules deployed');
} else if (cmd === 'anon') {
    const base = `https://identitytoolkit.googleapis.com/admin/v2/projects/${PROJECT}/config`;
    const h = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'x-goog-user-project': PROJECT };
    const r = await fetch(`${base}?updateMask=signIn.anonymous.enabled`, {
        method: 'PATCH',
        headers: h,
        body: JSON.stringify({ signIn: { anonymous: { enabled: true } } }),
    });
    const d = await r.json();
    if (!r.ok) {
        console.error(`could not enable: ${r.status} ${d.error?.message ?? JSON.stringify(d)}`);
        console.error('Do it by hand: Firebase console → Authentication → Get started → Sign-in method → Anonymous → Enable.');
        process.exit(1);
    }
    console.log('anonymous sign-in enabled:', d.signIn?.anonymous?.enabled === true);
} else if (cmd === 'snapshot') {
    // Freeze the finished auction into the repo (home page stats + stats card read this file, not Firebase)
    const [results, teams, startTeams] = await Promise.all([rtdb(token, 'GET', 'live/results'), rtdb(token, 'GET', 'live/teams'), teamsFromSupabase()]);
    const keep = (r) => ({ name: r.name, status: r.status, team: r.team ?? null, price: r.price ?? null, base: r.base ?? null, role: r.role ?? null, os: !!r.os, set: r.set ?? null, at: r.at });
    const out = {
        takenAt: new Date().toISOString(),
        results: Object.fromEntries(Object.entries(results ?? {}).sort(([, a], [, b]) => a.at - b.at).map(([pid, r]) => [pid, keep(r)])),
        teams,
        start: startTeams.teams,
    };
    const file = new URL('../lib/auction-2027-final.json', import.meta.url);
    fs.writeFileSync(file, JSON.stringify(out, null, 1) + '\n');
    const all = Object.values(out.results);
    console.log(`snapshot: ${all.filter((r) => r.status === 'sold').length} sold, ${all.filter((r) => r.status === 'unsold').length} unsold -> lib/auction-2027-final.json`);
} else if (cmd === 'seed') {
    const { teams, missing } = await teamsFromSupabase();
    const meta = (await rtdb(token, 'GET', 'live/meta')) ?? { state: 'pre', chat: true };
    await rtdb(token, 'PATCH', '', { 'live/teams': teams, 'live/meta': meta });
    console.log(table(teams, null));
    if (missing.length) console.log(`\nWARNING no purse in Supabase for: ${missing.join(', ')} (set to ₹0)`);
    console.log('\nseeded live/teams and live/meta');
} else if (cmd === 'status') {
    const [live, { teams }] = await Promise.all([rtdb(token, 'GET', 'live'), teamsFromSupabase()]);
    const results = Object.values(live?.results ?? {});
    const chat = await rtdb(token, 'GET', 'chat', undefined).catch(() => null);
    console.log(`meta:    ${JSON.stringify(live?.meta ?? null)}`);
    console.log(`current: ${live?.current ? `${live.current.name} (${live.current.status}, bid ${fmt(live.current.bid)})` : '—'}`);
    console.log(`results: ${results.filter((r) => r.status === 'sold').length} sold, ${results.filter((r) => r.status === 'unsold').length} unsold`);
    console.log(`chat:    ${chat ? Object.keys(chat).length : 0} messages\n`);
    console.log(table(live?.teams, teams));
} else if (cmd === 'reset') {
    await rtdb(token, 'PATCH', '', { 'live/current': null, 'live/results': null, chat: null, rate: null });
    console.log('cleared live/current, live/results, chat, rate');
} else {
    console.log('usage: npm run fb -- rules | anon | seed | status | reset');
    process.exit(1);
}
