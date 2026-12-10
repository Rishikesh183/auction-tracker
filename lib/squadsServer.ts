import { unstable_cache } from 'next/cache';
import { supabaseServer } from './supabaseServer';
import { SEASON } from './teams';
import { normalizeTrade, type SquadPlayer, type Trade } from './squads';

// SERVER ONLY. Cached snapshot of the season's squads for server-rendered pages
// (SEO: search engines and AI crawlers get the full lists in the HTML).
// FROZEN: retention is over, so this refreshes once a day (each refresh = ISR writes on Vercel,
// and the Hobby plan's ISR write quota is nearly used up). Live updates reach viewers via
// /api/squads polling; a redeploy also refreshes everything.

export interface SquadSnapshot {
    players: SquadPlayer[];
    teams: { team_code: string; purse: number | null }[];
    trades: Trade[];
    at: string;
}

/** Trade history, newest first. Empty (not an error) if supabase/trades.sql hasn't been run. */
export async function fetchTrades(): Promise<Trade[]> {
    const { data, error } = await supabaseServer
        .from('trades')
        .select('*')
        .eq('season', SEASON)
        .order('seq', { ascending: false })
        .limit(200);
    if (error) {
        console.error('trades fetch failed (run supabase/trades.sql?)', error.message);
        return [];
    }
    return (data ?? []).map(normalizeTrade);
}

async function loadSnapshot(): Promise<SquadSnapshot> {
    const [p, t, tr] = await Promise.all([
        supabaseServer.from('squad_players').select('*').eq('season', SEASON).limit(1000),
        supabaseServer.from('season_teams').select('team_code, purse').eq('season', SEASON),
        fetchTrades(),
    ]);
    if (p.error) throw p.error;
    if (t.error) throw t.error;
    return {
        trades: tr,
        players: (p.data ?? []).map((r) => ({ ...r, price: Number(r.price) })),
        teams: (t.data ?? []).map((r) => ({ team_code: r.team_code, purse: r.purse == null ? null : Number(r.purse) })),
        at: new Date().toISOString(),
    };
}

const FROZEN_S = 86_400; // 1 day

/** Pages + llms.txt. */
export const getSquadSnapshot = unstable_cache(loadSnapshot, ['squad-snapshot'], { revalidate: FROZEN_S });

/** Share images: rendering a PNG is expensive and link previews are cached by apps anyway. */
const getSquadSnapshotForOg = unstable_cache(loadSnapshot, ['squad-snapshot-og'], { revalidate: FROZEN_S });

// Last good snapshot on this server instance, so a Supabase outage during a
// page re-render doesn't replace the cached page with empty lists.
let lastGood: SquadSnapshot | null = null;

/** Snapshot or null (pages still render if the DB is unreachable). */
export async function trySquadSnapshot({ og = false } = {}): Promise<SquadSnapshot | null> {
    try {
        lastGood = await (og ? getSquadSnapshotForOg() : getSquadSnapshot());
        return lastGood;
    } catch (e) {
        console.error('squad snapshot failed', e);
        return lastGood;
    }
}
