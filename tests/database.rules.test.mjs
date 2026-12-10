// Security-rule tests for database.rules.json, run against the local RTDB emulator:
//   npm run test:rules
// (needs Java; firebase-tools@13 works with Java 11-17, v14+ needs Java 21)
import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';

const TS = { '.sv': 'timestamp' };
const inc = (n) => ({ '.sv': { increment: n } });
const env = await initializeTestEnvironment({
  projectId: 'demo-auction',
  database: { rules: fs.readFileSync('database.rules.json', 'utf8'), host: '127.0.0.1', port: 9000 },
});
const anon = env.unauthenticatedContext().database();
const admin = env.authenticatedContext('admin-1', { admin: true }).database();
const u1 = env.authenticatedContext('u1').database();
const u2 = env.authenticatedContext('u2').database();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
async function t(name, p) { try { await p; pass++; console.log('ok  ', name); } catch (e) { fail++; console.log('FAIL', name, e.message); } }

const cur = { pid: 'virat-kohli', name: 'Virat Kohli', role: 'BAT', os: false, base: 200, bid: 0, n: 0, status: 'bidding', at: TS };
await t('anon read live', assertSucceeds(anon.ref('live').once('value')));
await t('anon write live denied', assertFails(anon.ref('live/current').set(cur)));
await t('user write live denied', assertFails(u1.ref('live/current').set(cur)));
await t('admin set current', assertSucceeds(admin.ref('live/current').set(cur)));
await t('admin bad status denied', assertFails(admin.ref('live/current/status').set('hacked')));
await t('admin extra field denied', assertFails(admin.ref('live/current/x').set(1)));
await t('admin bid', assertSucceeds(admin.ref('live/current').update({ bid: 210, team: 'MI', n: 1, at: TS })));
await t('admin seed teams', assertSucceeds(admin.ref('live/teams').set({ MI: { purse: 1000, n: 20, os: 6 } })));
await t('admin sold multipath', assertSucceeds(admin.ref().update({
  'live/current/status': 'sold', 'live/results/virat-kohli': { name: 'Virat Kohli', status: 'sold', team: 'MI', price: 210, base: 200, os: false, role: 'BAT', set: 'Marquee 1', at: TS },
  'live/teams/MI/purse': inc(-210), 'live/teams/MI/n': inc(1), 'live/teams/MI/os': inc(0),
})));
const mi = (await admin.ref('live/teams/MI').once('value')).val();
await t('purse decremented', mi.purse === 790 && mi.n === 21 ? Promise.resolve() : Promise.reject(new Error(JSON.stringify(mi))));
await t('result extra field denied', assertFails(admin.ref('live/results/x').set({ name: 'X', status: 'sold', at: TS, junk: 1 })));
await t('result long set denied', assertFails(admin.ref('live/results/x').set({ name: 'X', status: 'unsold', set: 'x'.repeat(41), at: TS })));
await t('admin meta', assertSucceeds(admin.ref('live/meta').set({ state: 'live', chat: false })));
await t('meta stream http denied', assertFails(admin.ref('live/meta/stream').set('http://x.com')));

const msg = (uid, text = 'hello') => ({ uid, name: 'Ravi', text, at: TS });
const send = (db, uid, key, m = msg(uid)) => db.ref().update({ [`chat/${key}`]: m, [`rate/${uid}`]: TS });
await t('chat closed denied', assertFails(send(u1, 'u1', 'm0')));
await admin.ref('live/meta/chat').set(true);
await t('anon chat read', assertSucceeds(anon.ref('chat').limitToLast(100).once('value')));
await t('anon chat write denied', assertFails(anon.ref('chat/m1').set({ uid: 'x', name: 'a', text: 'b', at: TS })));
await t('chat without rate denied', assertFails(u1.ref('chat/m1').set(msg('u1'))));
await t('chat ok', assertSucceeds(send(u1, 'u1', 'm1')));
await t('chat too fast denied', assertFails(send(u1, 'u1', 'm2')));
await t('chat spoof uid denied', assertFails(send(u2, 'u2', 'm3', msg('u1'))));
await t('chat long text denied', assertFails(send(u2, 'u2', 'm3', msg('u2', 'x'.repeat(201)))));
await t('chat extra field denied', assertFails(send(u2, 'u2', 'm3', { ...msg('u2'), admin: true })));
await t('chat overwrite other msg denied', assertFails(send(u2, 'u2', 'm1', msg('u2'))));
await t('user delete msg denied', assertFails(u2.ref('chat/m1').remove()));
await t('write other rate denied', assertFails(u2.ref('rate/u1').set(TS)));
await t('rate delete denied', assertFails(u1.ref('rate/u1').remove()));
await t('user read bans denied', assertFails(u1.ref('bans').once('value')));
await t('user write bans denied', assertFails(u1.ref('bans/u2').set(true)));
await t('admin ban u2', assertSucceeds(admin.ref('bans/u2').set(true)));
await t('banned denied', assertFails(send(u2, 'u2', 'm4')));
await sleep(3100);
await t('chat ok after cooldown', assertSucceeds(send(u1, 'u1', 'm5')));
await t('admin delete msg', assertSucceeds(admin.ref('chat/m1').remove()));
await t('admin prune (multi-path delete)', assertSucceeds(admin.ref().update({ 'chat/m5': null, 'chat/zz-missing': null })));
await t('user prune denied', assertFails(u1.ref().update({ 'chat/m5': null })));
await t('user clear chat denied', assertFails(u1.ref('chat').remove()));
await t('admin clear chat', assertSucceeds(admin.ref('chat').remove()));
await t('admin cannot write chat root', assertFails(admin.ref('chat').set({ a: 1 })));
await t('root write denied', assertFails(u1.ref('other').set(1)));
await t('admin reset', assertSucceeds(admin.ref().update({ 'live/current': null, 'live/results': null })));
console.log(`\n${pass} passed, ${fail} failed`);
await env.cleanup();
process.exit(fail ? 1 : 0);
