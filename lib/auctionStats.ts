// Final IPL 2027 auction numbers, worked out from the frozen snapshot (lib/auction-2027-final.json,
// written by `npm run fb -- snapshot` after the auction). Pure data: used by the home page section
// and the downloadable stats card. No Firebase reads.

import final from './auction-2027-final.json';
import { TEAMS } from './teams';
import type { Role } from './auction';

export interface FinalResult {
    pid: string;
    name: string;
    status: 'sold' | 'unsold';
    team: string | null;
    /** lakhs */
    price: number | null;
    /** lakhs */
    base: number | null;
    role: Role | null;
    os: boolean;
    set: string | null;
    at: number;
}

export interface TeamStat {
    code: string;
    bought: number;
    /** lakhs */
    spent: number;
    /** lakhs, committed purse after the auction */
    left: number;
    /** lakhs, purse going in */
    start: number;
    squad: number;
    os: number;
    /** costliest buy */
    top: FinalResult | null;
}

export interface AuctionStats {
    sold: number;
    unsold: number;
    /** lakhs */
    spent: number;
    overseasSold: number;
    /** lakhs spent on overseas players */
    overseasSpent: number;
    topBuys: FinalResult[];
    /** biggest price / base multiples (sold above base only) */
    jumps: (FinalResult & { x: number })[];
    teams: TeamStat[];
    /** by spend, most first */
    biggestSpender: TeamStat;
    mostBuys: TeamStat;
    roles: { role: Role; label: string; count: number; spent: number }[];
    /** highest base price players that went unsold */
    bigUnsold: FinalResult[];
}

const ROLE_LABEL: Record<Role, string> = { BAT: 'Batters', BOWL: 'Bowlers', AR: 'All-rounders', WK: 'Wicketkeepers' };

type Snapshot = {
    results: Record<string, Omit<FinalResult, 'pid'>>;
    teams: Record<string, { purse: number; n: number; os: number }>;
    start: Record<string, { purse: number; n: number; os: number }>;
};

export function auctionStats(snap: Snapshot = final as Snapshot): AuctionStats {
    const all: FinalResult[] = Object.entries(snap.results).map(([pid, r]) => ({ pid, ...r }));
    const sold = all.filter((r) => r.status === 'sold' && r.team && r.price != null);
    const unsold = all.filter((r) => r.status === 'unsold');
    const byPrice = [...sold].sort((a, b) => b.price! - a.price! || a.at - b.at);

    const teams: TeamStat[] = TEAMS.map(({ code }) => {
        const buys = byPrice.filter((r) => r.team === code);
        const t = snap.teams[code];
        const s = snap.start[code];
        return {
            code,
            bought: buys.length,
            spent: buys.reduce((n, r) => n + r.price!, 0),
            left: t?.purse ?? 0,
            start: s?.purse ?? 0,
            squad: t?.n ?? 0,
            os: t?.os ?? 0,
            top: buys[0] ?? null,
        };
    });
    const bySpend = [...teams].sort((a, b) => b.spent - a.spent);
    const byBuys = [...teams].sort((a, b) => b.bought - a.bought || b.spent - a.spent);

    const jumps = sold
        .filter((r) => r.base && r.price! > r.base)
        .map((r) => ({ ...r, x: r.price! / r.base! }))
        .sort((a, b) => b.x - a.x || b.price! - a.price!);

    const roles = (Object.keys(ROLE_LABEL) as Role[]).map((role) => {
        const rs = sold.filter((r) => r.role === role);
        return { role, label: ROLE_LABEL[role], count: rs.length, spent: rs.reduce((n, r) => n + r.price!, 0) };
    });

    const os = sold.filter((r) => r.os);
    return {
        sold: sold.length,
        unsold: unsold.length,
        spent: sold.reduce((n, r) => n + r.price!, 0),
        overseasSold: os.length,
        overseasSpent: os.reduce((n, r) => n + r.price!, 0),
        topBuys: byPrice.slice(0, 5),
        jumps: jumps.slice(0, 3),
        teams: bySpend,
        biggestSpender: bySpend[0],
        mostBuys: byBuys[0],
        roles,
        bigUnsold: [...unsold].sort((a, b) => (b.base ?? 0) - (a.base ?? 0) || a.at - b.at).slice(0, 5),
    };
}

/** "×14" / "×6.5" */
export const formatX = (x: number) => `×${x >= 10 ? Math.round(x) : Math.round(x * 10) / 10}`;
