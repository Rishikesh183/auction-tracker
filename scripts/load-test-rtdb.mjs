// Auction-day load test: N viewers listening to live/ over separate RTDB connections.
// Fire bids from /admin/auction-2027 while this runs; it prints bid-to-viewer latency
// (server write time -> received here) every 10 s.
//
//   npm run loadtest -- 100      (reads .env / .env.local)
//
// Watch Firebase console → Realtime Database → Usage (connections, downloads) meanwhile.
// Each listener is a real connection and downloads real bytes: 100 listeners x a few
// hundred bids is a few MB, i.e. cents. Don't leave it running.
import { initializeApp } from 'firebase/app';
import { getDatabase, ref, onValue, goOffline } from 'firebase/database';

const N = Number(process.argv[2] || 50);
const config = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    databaseURL: process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};
if (!config.databaseURL) {
    console.error('Set NEXT_PUBLIC_FIREBASE_* (npm run loadtest reads .env / .env.local)');
    process.exit(1);
}

let latencies = [];
let updates = 0;
const online = new Array(N).fill(false);
const dbs = [];

for (let i = 0; i < N; i++) {
    const app = initializeApp(config, `viewer-${i}`);
    const db = getDatabase(app);
    dbs.push(db);
    let offset = 0;
    let lastAt = 0;
    onValue(ref(db, '.info/serverTimeOffset'), (s) => (offset = s.val() || 0));
    onValue(ref(db, '.info/connected'), (s) => (online[i] = s.val() === true));
    onValue(ref(db, 'live/current'), (s) => {
        const c = s.val();
        if (!c?.at || c.at === lastAt) return;
        const first = lastAt === 0;
        lastAt = c.at;
        if (first) return; // initial load, not a live update
        updates++;
        latencies.push(Date.now() + offset - c.at);
    });
}

const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.floor((p / 100) * arr.length))];

const timer = setInterval(() => {
    const l = latencies.sort((a, b) => a - b);
    console.log(
        `${new Date().toLocaleTimeString()}  listeners ${N}  connected ${online.filter(Boolean).length}  updates ${updates}` +
            (l.length ? `  latency ms p50 ${pct(l, 50)}  p95 ${pct(l, 95)}  max ${l[l.length - 1]}` : '  (no bids yet)')
    );
    latencies = [];
}, 10_000);

process.on('SIGINT', () => {
    clearInterval(timer);
    dbs.forEach((db) => goOffline(db));
    console.log('\nstopped');
    process.exit(0);
});
console.log(`Opening ${N} listeners on ${config.databaseURL} ... Ctrl+C to stop.`);
