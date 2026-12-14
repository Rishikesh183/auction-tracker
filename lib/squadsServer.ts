import { unstable_cache } from 'next/cache';
import { supabaseServer } from './supabaseServer';
import { SEASON } from './teams';
import { normalizeTrade, type SquadPlayer, type Trade } from './squads';

// SERVER ONLY. Cached snapshot of the season's squads for server-rendered pages
// (SEO: search engines and AI crawlers get the full lists in the HTML).
// Refreshed on a timer (not on every admin write): live updates reach viewers via /api/squads.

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
        // Fixed row order: same data must give byte-identical output (see below)
        supabaseServer.from('squad_players').select('*').eq('season', SEASON).order('id').limit(1000),
        supabaseServer.from('season_teams').select('team_code, purse').eq('season', SEASON).order('team_code'),
        fetchTrades(),
    ]);
    if (p.error) throw p.error;
    if (t.error) throw t.error;
    const players = (p.data ?? []).map((r) => ({ ...r, price: Number(r.price) }));
    // `at` = newest row change, NOT the fetch time. Vercel bills an ISR write only when a
    // revalidation produces different output; a clock timestamp here made every 60 s refresh
    // (and every page built from it) a new ~15-unit write, so traffic drove ISR writes.
    const at = players.reduce((m, r) => (r.updated_at && r.updated_at > m ? r.updated_at : m), '') || '2026-01-01T00:00:00.000Z';
    return {
        trades: tr,
        players,
        teams: (t.data ?? []).map((r) => ({ team_code: r.team_code, purse: r.purse == null ? null : Number(r.purse) })),
        at,
    };
}

/** Pages + llms.txt: at most one DB read per minute. */
export const getSquadSnapshot = unstable_cache(loadSnapshot, ['squad-snapshot'], { revalidate: 60 });

/** Share images: rendering a PNG is expensive and link previews are cached by apps anyway. */
const getSquadSnapshotForOg = unstable_cache(loadSnapshot, ['squad-snapshot-og'], { revalidate: 600 });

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
