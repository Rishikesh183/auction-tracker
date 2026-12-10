'use client';

import { useEffect, useRef, useState } from 'react';
import { firebaseConfigured, getDb } from './firebase';
import { EMPTY_LIVE, normalizeLive, type LiveState } from './auction';

/** Disconnect a hidden tab after this long: a background tab still downloads every bid. */
const HIDDEN_OFFLINE_MS = 2 * 60_000;

export interface BidStep {
    team: string | null;
    bid: number;
}

/**
 * Live auction state from Firebase RTDB over one socket (no Vercel requests).
 * One onValue on `live`: RTDB sends only the changed fields after the first load,
 * so a bid costs each viewer a few hundred bytes.
 */
export function useAuction({ enabled = true, stayOnline = false } = {}) {
    const [state, setState] = useState<LiveState>(EMPTY_LIVE);
    const [loaded, setLoaded] = useState(false);
    const [connected, setConnected] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** Bids seen for the current player (built client-side from successive updates). */
    const [trail, setTrail] = useState<BidStep[]>([]);
    const trailPid = useRef<string | null>(null);

    useEffect(() => {
        if (!enabled || !firebaseConfigured) return;
        let cancelled = false;
        let cleanup = () => {};

        getDb()
            .then(({ db, m }) => {
                if (cancelled) return;
                const offLive = m.onValue(
                    m.ref(db, 'live'),
                    (snap) => {
                        const next = normalizeLive(snap.val());
                        setState(next);
                        setLoaded(true);
                        setError(null);
                        const c = next.current;
                        if (!c) return;
                        setTrail((t) => {
                            if (trailPid.current !== c.pid) {
                                trailPid.current = c.pid;
                                return c.n > 0 ? [{ team: c.team ?? null, bid: c.bid }] : [];
                            }
                            if (c.n === 0) return [];
                            const last = t[t.length - 1];
                            if (last && last.bid === c.bid && last.team === (c.team ?? null)) return t;
                            // an undo lowers the bid: drop steps above it
                            const kept = t.filter((s) => s.bid < c.bid);
                            return [...kept, { team: c.team ?? null, bid: c.bid }].slice(-12);
                        });
                    },
                    (e) => setError(e.message)
                );
                const offConn = m.onValue(m.ref(db, '.info/connected'), (s) => setConnected(s.val() === true));

                let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
                const onVis = () => {
                    if (stayOnline) return; // admin console: never drop the socket
                    if (document.visibilityState === 'hidden') {
                        hiddenTimer = setTimeout(() => m.goOffline(db), HIDDEN_OFFLINE_MS);
                    } else {
                        if (hiddenTimer) clearTimeout(hiddenTimer);
                        hiddenTimer = null;
                        m.goOnline(db);
                    }
                };
                document.addEventListener('visibilitychange', onVis);

                cleanup = () => {
                    offLive();
                    offConn();
                    if (hiddenTimer) clearTimeout(hiddenTimer);
                    document.removeEventListener('visibilitychange', onVis);
                };
            })
            .catch((e) => !cancelled && setError((e as Error).message));

        return () => {
            cancelled = true;
            cleanup();
        };
    }, [enabled, stayOnline]);

    return { state, loaded, connected, error: firebaseConfigured ? error : 'Live updates are not configured yet', trail };
}
