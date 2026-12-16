'use client';

// Admin-only writes to the live auction. The browser writes RTDB directly after
// signing in with a custom token carrying { admin: true } (see /api/admin/firebase-token
// and database.rules.json), so a bid never touches Vercel.
// Designed for ONE operator at a time: writes set absolute values.

import { getDb, getFirebaseAuth } from './firebase';
import { CHAT_WINDOW, playerId, type LiveCurrent, type LiveMeta, type LiveResult, type LiveTeam, type Role } from './auction';

/** RTDB rejects undefined: drop those keys. */
function clean<T extends Record<string, unknown>>(o: T): T {
    return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/** Sign this browser in to Firebase as an admin. Returns the Firebase uid. */
export async function signInAdmin(): Promise<string> {
    const { auth, m } = await getFirebaseAuth();
    await auth.authStateReady();
    const user = auth.currentUser;
    if (user) {
        const t = await user.getIdTokenResult();
        if (t.claims.admin === true) return user.uid;
    }
    const res = await fetch('/api/admin/firebase-token', { method: 'POST', cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(data.error || `Token request failed (${res.status})`) as Error & { status?: number };
        err.status = res.status;
        throw err;
    }
    const cred = await m.signInWithCustomToken(auth, data.token);
    return cred.user.uid;
}

export interface NewPlayer {
    name: string;
    role?: Role | null;
    os?: boolean;
    base: number;
    set?: string | null;
}

/** Put a player under the hammer (replaces live/current). */
export async function bringPlayer(p: NewPlayer) {
    const { db, m } = await getDb();
    const name = p.name.replace(/\s+/g, ' ').trim();
    await m.set(
        m.ref(db, 'live/current'),
        clean({
            pid: playerId(name),
            name,
            role: p.role || undefined,
            os: Boolean(p.os),
            base: Math.round(p.base),
            bid: 0,
            n: 0,
            status: 'bidding',
            set: p.set?.trim() || undefined,
            at: m.serverTimestamp(),
        })
    );
}

/** Set the bid (also used for undo). team null + n 0 = back to no bids. */
export async function setBid(bid: number, team: string | null, n: number) {
    const { db, m } = await getDb();
    await m.update(m.ref(db, 'live/current'), {
        bid: Math.round(bid),
        team: team ?? null,
        n,
        status: 'bidding',
        at: m.serverTimestamp(),
    });
}

type Db = Awaited<ReturnType<typeof getDb>>;

/** Purse / squad / overseas changes per team, merged so one team never gets two writes to the same path. */
function teamPatch(m: Db['m'], moves: { team: string; price: number; os: boolean; sign: 1 | -1 }[]) {
    const per = new Map<string, { purse: number; n: number; os: number }>();
    for (const x of moves) {
        const t = per.get(x.team) ?? { purse: 0, n: 0, os: 0 };
        // sign +1 = player joins (purse goes down), -1 = player leaves (money back)
        t.purse -= x.sign * x.price;
        t.n += x.sign;
        t.os += x.os ? x.sign : 0;
        per.set(x.team, t);
    }
    const patch: Record<string, unknown> = {};
    for (const [team, d] of per) {
        if (d.purse) patch[`live/teams/${team}/purse`] = m.increment(d.purse);
        if (d.n) patch[`live/teams/${team}/n`] = m.increment(d.n);
        if (d.os) patch[`live/teams/${team}/os`] = m.increment(d.os);
    }
    return patch;
}

/**
 * Hammer down: current -> sold, result recorded, team purse/squad updated in one atomic write.
 * `prev` = this player's existing result, if any: a player sold earlier and sold again
 * (brought back by mistake) refunds the first sale instead of charging twice.
 */
export async function markSold(c: LiveCurrent, prev?: LiveResult) {
    if (!c.team || c.n === 0) throw new Error('No bid to sell at');
    const { db, m } = await getDb();
    const result: LiveResult = clean({
        name: c.name,
        status: 'sold' as const,
        team: c.team,
        price: c.bid,
        base: c.base,
        role: c.role || undefined,
        os: Boolean(c.os),
        set: c.set || undefined,
        at: m.serverTimestamp() as unknown as number,
    });
    await m.update(m.ref(db), {
        'live/current/status': 'sold',
        'live/current/at': m.serverTimestamp(),
        [`live/results/${c.pid}`]: result,
        ...teamPatch(m, [
            ...(prev?.status === 'sold' && prev.team ? [{ team: prev.team, price: prev.price ?? 0, os: Boolean(prev.os), sign: -1 as const }] : []),
            { team: c.team, price: c.bid, os: Boolean(c.os), sign: 1 },
        ]),
    });
}

/** Correct a sale (wrong team clicked, wrong price): moves the money and squad counts. */
export async function editSale(pid: string, r: LiveResult, team: string, price: number, current: LiveCurrent | null) {
    if (r.status !== 'sold' || !r.team) throw new Error('Only a sold player can be edited');
    if (!(price > 0)) throw new Error('Enter a price');
    const { db, m } = await getDb();
    const patch: Record<string, unknown> = {
        [`live/results/${pid}/team`]: team,
        [`live/results/${pid}/price`]: Math.round(price),
        ...teamPatch(m, [
            { team: r.team, price: r.price ?? 0, os: Boolean(r.os), sign: -1 },
            { team, price: Math.round(price), os: Boolean(r.os), sign: 1 },
        ]),
    };
    // still on screen as SOLD: fix the big display too
    if (current?.pid === pid && current.status === 'sold') {
        patch['live/current/team'] = team;
        patch['live/current/bid'] = Math.round(price);
    }
    await m.update(m.ref(db), patch);
}

/**
 * Hammer down, no sale. `prev` = this player's existing result: if he had been sold earlier
 * (result undone back to bidding, or brought back by mistake) that team gets its money back.
 */
export async function markUnsold(c: LiveCurrent, prev?: LiveResult) {
    const { db, m } = await getDb();
    await m.update(m.ref(db), {
        ...(prev?.status === 'sold' && prev.team ? teamPatch(m, [{ team: prev.team, price: prev.price ?? 0, os: Boolean(prev.os), sign: -1 }]) : {}),
        'live/current/status': 'unsold',
        'live/current/bid': 0,
        'live/current/team': null,
        'live/current/n': 0,
        'live/current/at': m.serverTimestamp(),
        [`live/results/${c.pid}`]: clean({
            name: c.name,
            status: 'unsold',
            base: c.base,
            role: c.role || undefined,
            os: Boolean(c.os),
            set: c.set || undefined,
            at: m.serverTimestamp(),
        }),
    });
}

/** Undo a sold/unsold result: removes it and gives the money back. */
export async function revertResult(pid: string, r: LiveResult, current: LiveCurrent | null) {
    const { db, m } = await getDb();
    const patch: Record<string, unknown> = { [`live/results/${pid}`]: null };
    if (r.status === 'sold' && r.team) Object.assign(patch, teamPatch(m, [{ team: r.team, price: r.price ?? 0, os: Boolean(r.os), sign: -1 }]));
    // If this player is still on screen, reopen bidding at the last bid
    if (current?.pid === pid) {
        patch['live/current/status'] = 'bidding';
        patch['live/current/at'] = m.serverTimestamp();
    }
    await m.update(m.ref(db), patch);
}

/** Overwrite every team's purse / squad size / overseas count. */
export async function seedTeams(teams: Record<string, LiveTeam>) {
    const { db, m } = await getDb();
    await m.set(m.ref(db, 'live/teams'), teams);
}

export async function setMeta(meta: LiveMeta) {
    const { db, m } = await getDb();
    await m.set(
        m.ref(db, 'live/meta'),
        clean({
            state: meta.state,
            msg: meta.msg?.trim() || undefined,
            chat: Boolean(meta.chat),
            // false/absent = Firebase chat (default); true = Embedded Chat backup on the public page
            widget: meta.widget === true,
            stream: meta.stream?.trim() || undefined,
            // 3 s is the default: store nothing
            slow: meta.slow && meta.slow > 3 ? Math.min(120, Math.round(meta.slow)) : undefined,
        })
    );
}

export async function clearCurrent() {
    const { db, m } = await getDb();
    await m.remove(m.ref(db, 'live/current'));
}

/** Wipe all results (for test runs before the real auction). Teams must be re-seeded after. */
export async function resetAuction() {
    const { db, m } = await getDb();
    await m.update(m.ref(db), { 'live/current': null, 'live/results': null });
}

export async function deleteChat(id: string) {
    const { db, m } = await getDb();
    await m.remove(m.ref(db, `chat/${id}`));
}

/**
 * Keep only the newest `keep` messages: deletes older ones in batches of 500.
 * Viewers only ever download the last CHAT_WINDOW anyway (limitToLast), so this
 * keeps storage and the admin's view small; it is not what caps viewer cost.
 * Safe to run from several admin tabs at once (deleting twice is a no-op).
 */
export async function pruneChat(keep = CHAT_WINDOW): Promise<number> {
    const { db, m } = await getDb();
    const chat = m.ref(db, 'chat');
    const newest = await m.get(m.query(chat, m.orderByKey(), m.limitToLast(keep)));
    if (newest.size < keep) return 0;
    let cut: string | null = null;
    newest.forEach((c) => {
        cut = c.key; // first child = oldest message we keep
        return true;
    });
    if (!cut) return 0;
    let deleted = 0;
    for (let round = 0; round < 20; round++) {
        const old = await m.get(m.query(chat, m.orderByKey(), m.endBefore(cut), m.limitToFirst(500)));
        if (!old.exists()) break;
        const patch: Record<string, null> = {};
        old.forEach((c) => {
            patch[`chat/${c.key}`] = null;
        });
        await m.update(m.ref(db), patch);
        deleted += old.size;
        if (old.size < 500) break;
    }
    return deleted;
}

export async function clearChat() {
    const { db, m } = await getDb();
    await m.remove(m.ref(db, 'chat'));
}

export async function banUser(uid: string) {
    const { db, m } = await getDb();
    await m.set(m.ref(db, `bans/${uid}`), true);
}
