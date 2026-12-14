'use client';

import { useCallback, useEffect, useState } from 'react';
import { firebaseConfigured, getDb, getFirebaseAuth } from './firebase';
import { CHAT_COOLDOWN_MS, CHAT_MAX, CHAT_NAME_MAX, CHAT_WINDOW, type ChatMessage } from './auction';

const NAME_KEY = 'cricmawa-chat-name';

/** Anonymous sign-in, done once, only when someone actually sends a message. */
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

/**
 * Last CHAT_WINDOW messages, live. Reading needs no sign-in.
 * `enabled = false` (chat panel closed) keeps the listener off, so viewers who
 * never open chat download none of it.
 */
export function useChat(enabled: boolean) {
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    // Chat panels only render after mount (client-only), so localStorage is safe here
    const [name, setNameState] = useState(() => (typeof window === 'undefined' ? '' : (localStorage.getItem(NAME_KEY) ?? '')));
    const [cooldownUntil, setCooldownUntil] = useState(0);

    const setName = useCallback((n: string) => {
        const v = cleanName(n);
        setNameState(v);
        localStorage.setItem(NAME_KEY, v);
    }, []);

    useEffect(() => {
        if (!enabled || !firebaseConfigured) return;
        let cancelled = false;
        let cleanup = () => {};
        getDb().then(({ db, m }) => {
            if (cancelled) return;
            // orderByKey: push keys sort by time. Same query as pruneChat, so its get() hits this cache.
            const q = m.query(m.ref(db, 'chat'), m.orderByKey(), m.limitToLast(CHAT_WINDOW));
            // Batch the initial burst of child_added into one render
            let pending: ChatMessage[] = [];
            let raf = 0;
            const flush = () => {
                raf = 0;
                const add = pending;
                pending = [];
                setMessages((list) => [...list, ...add].slice(-CHAT_WINDOW));
            };
            const offAdd = m.onChildAdded(q, (s) => {
                pending.push({ id: s.key!, ...(s.val() as Omit<ChatMessage, 'id'>) });
                if (!raf) raf = requestAnimationFrame(flush);
            });
            // Fires when an admin deletes a message, or when it scrolls out of the window
            const offRemove = m.onChildRemoved(q, (s) => setMessages((list) => list.filter((x) => x.id !== s.key)));
            cleanup = () => {
                offAdd();
                offRemove();
                if (raf) cancelAnimationFrame(raf);
            };
        });
        return () => {
            cancelled = true;
            cleanup();
            setMessages([]);
        };
    }, [enabled]);

    /** Throws a readable Error on failure. */
    const send = useCallback(
        async (raw: string) => {
            const text = raw.replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX);
            if (!text) return;
            if (!name) throw new Error('Pick a name first');
            if (Date.now() < cooldownUntil) throw new Error('Slow down a little');
            const [uid, { db, m }] = await Promise.all([chatUid(), getDb()]);
            const key = m.push(m.ref(db, 'chat')).key!;
            try {
                // Message + rate stamp in one atomic write: the rules reject it unless
                // rate/{uid} moves forward by >= 3 s, so the limit can't be skipped.
                await m.update(m.ref(db), {
                    [`chat/${key}`]: { uid, name, text, at: m.serverTimestamp() },
                    [`rate/${uid}`]: m.serverTimestamp(),
                });
                setCooldownUntil(Date.now() + CHAT_COOLDOWN_MS);
            } catch (e) {
                const msg = String((e as Error).message || e);
                if (/permission/i.test(msg)) throw new Error('Not sent: chat may be closed, or you are sending too fast');
                throw e;
            }
        },
        [name, cooldownUntil]
    );

    return { messages, name, setName, send, cooldownUntil };
}
