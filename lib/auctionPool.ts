import type { Role } from './auction';

// The official IPL 2027 auction list, in auction order, so the admin can bring
// players up with one click instead of typing 228 names live.
// Fill this in from the BCCI shortlist before the 16th. base is in LAKHS.
// Released players from the retention data are suggested too (see the admin console),
// so anything missing here can still be picked or typed by hand.
//
// Photos: drop <name-slug>.webp into public/players/AUCTION/ (e.g. cameron-green.webp);
// the page finds them by name.

export interface PoolPlayer {
    name: string;
    role?: Role;
    os?: boolean;
    base: number;
    set?: string;
}

export const AUCTION_POOL: PoolPlayer[] = [
    // { name: 'Cameron Green', role: 'AR', os: true, base: 200, set: 'Marquee 1' },
];
