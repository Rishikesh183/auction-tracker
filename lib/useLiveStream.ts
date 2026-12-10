'use client';

import { useCallback, useEffect, useState } from 'react';

// Every page's header polls this. 60 s keeps auction-day traffic to ~30k requests/h
// at 500 tabs; the auction page itself gets the stream link from Firebase instead.
const POLL_MS = 60_000;

/** Current live stream link (null = not live). Polls so the button appears without a reload. */
export function useLiveStream({ poll = true, fresh = false } = {}) {
    const [url, setUrl] = useState<string | null>(null);
    const [loaded, setLoaded] = useState(false);

    const reload = useCallback(async () => {
        try {
            // fresh (admin): unique URL skips the CDN cache. Viewers share the CDN-cached answer.
            const r = await fetch(fresh ? `/api/live-stream?t=${Date.now()}` : '/api/live-stream', fresh ? { cache: 'no-store' } : undefined);
            if (r.ok) setUrl((await r.json()).url ?? null);
        } catch {
            /* keep last value */
        } finally {
            setLoaded(true);
        }
    }, [fresh]);

    useEffect(() => {
        reload();
        if (!poll) return;
        const t = setInterval(() => {
            if (document.visibilityState === 'visible') reload();
        }, POLL_MS);
        const onVis = () => document.visibilityState === 'visible' && reload();
        document.addEventListener('visibilitychange', onVis);
        return () => {
            clearInterval(t);
            document.removeEventListener('visibilitychange', onVis);
        };
    }, [reload, poll]);

    return { url, loaded, setUrl, reload };
}
