'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { firebaseConfigured, getDb, getFirebaseAuth } from './firebase';
import {
    CHAT_COOLDOWN_MS,
    CHAT_JOIN_WAIT_MS,
    CHAT_LINK_RE,
    CHAT_MAX,
    CHAT_NAME_MAX,
    CHAT_NAME_RESERVED_RE,
    CHAT_WINDOW,
    type ChatMessage,
} from './auction';

// Live chat over the same Firebase socket as the auction.
//
// What the rules enforce (database.rules.json), mirrored here only to show clear messages:
//  - chat must be open (live/meta/chat), sender not muted (bans/{uid})
//  - a new account waits CHAT_JOIN_WAIT_MS after joining (joined/{uid}) before its first message
//  - one message per person every 3 s, or the admin's slow mode (live/meta/slow)
//  - at most one message every 200 ms across the whole chat (chatTick): a hard cap on cost
//  - no links, no reserved names (admin, cricmawa, moderator, official)
//
// Anything going wrong in here must never break the auction page: failures turn into
// `unavailable` (shown as "Chat is closed right now") or a readable error on send.

const NAME_KEY = 'cricmawa-chat-name';

/** Anonymous sign-in, done once, only when someone joins the chat. */
async function chatUid(): Promise<string> {
    const { auth, m } = await getFirebaseAuth();
    await auth.authStateReady();
    if (auth.currentUser) return auth.currentUser.uid;
    const cred = await m.signInAnonymously(auth);
    return cred.user.uid;
}

export function cleanName(s: string) {
    return s.replace(/\s+/g, ' ').trim().slice(0, CHAT_NAME_MAX);
}

/** Reason a chat name can't be used, or null. */
export function nameProblem(name: string, admin: boolean): string | null {
    if (!admin && CHAT_NAME_RESERVED_RE.test(name)) return 'That name is reserved. Pick another.';
    return null;
}

const isPermission = (e: unknown) => /permission|denied/i.test(String((e as Error)?.message ?? e));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isMessage(v: unknown): v is Omit<ChatMessage, 'id'> {
    const m = v as Partial<ChatMessage> | null;
    return Boolean(m && typeof m.text === 'string' && typeof m.name === 'string' && typeof m.uid === 'string');
}

interface Options {
    /** live/meta/slow: seconds between one person's messages */
    slowS?: number | null;
    /** admin console: skips the join wait and name check (the rules exempt admins) */
    admin?: boolean;
    /** live/meta/chat */
    chatOn?: boolean;
}

/**
 * Last CHAT_WINDOW messages, live. Reading needs no sign-in.
 * `enabled = false` (chat panel closed) keeps the listener off, so viewers who
 * never open chat download none of it.
 */
export function useChat(enabled: boolean, { slowS, admin = false, chatOn = true }: Options = {}) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    // Chat panels only render after mount (client-only), so localStorage is safe here
    const [name, setNameState] = useState(() => {
        try {
            return typeof window === 'undefined' ? '' : (localStorage.getItem(NAME_KEY) ?? '');
        } catch {
            return '';
        }
    });
    const [cooldownUntil, setCooldownUntil] = useState(0);
    /** local time when this account may send its first message (join wait) */
    const [readyAt, setReadyAt] = useState(0);
    /** reading or joining failed: the panel shows "closed" instead of breaking */
    const [unavailable, setUnavailable] = useState(false);
    const [connected, setConnected] = useState(true);
    const lastSent = useRef('');
    const gapMs = Math.max(CHAT_COOLDOWN_MS, (slowS ?? 0) * 1000);

    const setName = useCallback((n: string) => {
        const v = cleanName(n);
        setNameState(v);
        try {
            localStorage.setItem(NAME_KEY, v);
        } catch {
            /* private mode */
        }
    }, []);

    // Messages
    useEffect(() => {
        if (!enabled || !firebaseConfigured) return;
        let cancelled = false;
        let cleanup = () => {};
        getDb()
            .then(({ db, m }) => {
                if (cancelled) return;
                // orderByKey: push keys sort by time. Same query as pruneChat, so its get() hits this cache.
                const q = m.query(m.ref(db, 'chat'), m.orderByKey(), m.limitToLast(CHAT_WINDOW));
                // Batch bursts of child_added into one render per frame (joins, busy moments)
                let pending: ChatMessage[] = [];
                let raf = 0;
                const flush = () => {
                    raf = 0;
                    const add = pending;
                    pending = [];
                    setMessages((list) => [...list, ...add].slice(-CHAT_WINDOW));
                };
                const fail = () => {
                    if (!cancelled) setUnavailable(true);
                };
                const offAdd = m.onChildAdded(
                    q,
                    (s) => {
                        const v = s.val();
                        if (!isMessage(v)) return; // a malformed message is skipped, never rendered
                        pending.push({ id: s.key!, uid: v.uid, name: v.name, text: v.text, at: typeof v.at === 'number' ? v.at : 0 });
                        if (!raf) raf = requestAnimationFrame(flush);
                    },
                    fail
                );
                // Fires when an admin deletes a message, or when it scrolls out of the window
                const offRemove = m.onChildRemoved(q, (s) => setMessages((list) => list.filter((x) => x.id !== s.key)), fail);
                const offConn = m.onValue(m.ref(db, '.info/connected'), (s) => setConnected(s.val() === true));
                setUnavailable(false);
                cleanup = () => {
                    offAdd();
                    offRemove();
                    offConn();
                    if (raf) cancelAnimationFrame(raf);
                };
            })
            .catch(() => {
                if (!cancelled) setUnavailable(true);
            });
        return () => {
            cancelled = true;
            cleanup();
            setMessages([]);
        };
    }, [enabled]);

    // Join: anonymous sign-in + joined/{uid} (write-once, server time). Starts the wait for new accounts.
    useEffect(() => {
        if (!enabled || !chatOn || !name || !firebaseConfigured) return;
        let cancelled = false;
        (async () => {
            try {
                const [uid, { db, m }] = await Promise.all([chatUid(), getDb()]);
                const ref = m.ref(db, `joined/${uid}`);
                let snap = await m.get(ref);
                if (!snap.exists()) {
                    await m.set(ref, m.serverTimestamp()).catch(() => {});
                    snap = await m.get(ref);
                }
                const joined = snap.val();
                if (typeof joined !== 'number') throw new Error('join failed');
                // server time -> this device's clock
                // (onlyOnce: the value is cached, so the callback can fire before onValue even returns)
                const offset = await new Promise<number>((res) => {
                    m.onValue(m.ref(db, '.info/serverTimeOffset'), (s) => res(Number(s.val()) || 0), { onlyOnce: true });
                });
                if (!cancelled) setReadyAt(admin ? 0 : joined + CHAT_JOIN_WAIT_MS - offset + 500);
            } catch {
                // anonymous sign-in off, rules not deployed, network: chat shows as closed, the page carries on
                if (!cancelled) setUnavailable(true);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [enabled, chatOn, name, admin]);

    /** Throws a readable Error on failure. */
    const send = useCallback(
        async (raw: string) => {
            const text = raw.replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
            if (!text) return;
            if (!name) throw new Error('Pick a name first');
            if (!admin && CHAT_LINK_RE.test(text)) throw new Error("Links aren't allowed in chat");
            if (text.toLowerCase() === lastSent.current) throw new Error('You just sent that');
            if (!connected) throw new Error("You're offline. Try again when you're back.");
            if (Date.now() < readyAt) throw new Error(`New here: you can chat in ${Math.ceil((readyAt - Date.now()) / 1000)} s`);
            if (Date.now() < cooldownUntil) throw new Error('Slow down a little');
            const [uid, { db, m }] = await Promise.all([chatUid(), getDb()]);
            // Message + per-person stamp + global stamp in one atomic write. The rules reject it
            // if this person is too fast, or if anyone posted in the last 200 ms (busy):
            // retry a couple of times after a short random wait, then give up politely.
            for (let attempt = 0; ; attempt++) {
                const key = m.push(m.ref(db, 'chat')).key!;
                try {
                    await m.update(m.ref(db), {
                        [`chat/${key}`]: { uid, name, text, at: m.serverTimestamp() },
                        [`rate/${uid}`]: m.serverTimestamp(),
                        chatTick: m.serverTimestamp(),
                    });
                    break;
                } catch (e) {
                    if (!isPermission(e)) throw new Error('Not sent. Check your connection and try again.');
                    if (attempt >= 4) throw new Error('Not sent: chat is busy or closed. Try again in a moment.');
                    await sleep(250 + Math.random() * 450);
                }
            }
            lastSent.current = text.toLowerCase();
            setCooldownUntil(Date.now() + gapMs);
        },
        [name, admin, connected, readyAt, cooldownUntil, gapMs]
    );

    return { messages, name, setName, send, cooldownUntil, readyAt, unavailable, gapMs };
}
