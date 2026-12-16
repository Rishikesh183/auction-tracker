// IPL 2027 auction: live state shape in Firebase RTDB + pure helpers.
// Safe on server and client.
//
// All money is stored in LAKHS as integers (100 L = ₹1 Cr) so bid maths never
// hits floating-point drift (0.1 + 0.2). Convert with lakhsToCr / formatLakhs.
//
// RTDB layout (see database.rules.json):
//   live/current          one small object, overwritten per bid
//   live/results/{pid}    sold / unsold record per player (latecomers get the list)
//   live/teams/{code}     purse left, squad size, overseas count
//   live/meta             show state, banner message, chat on/off, stream link
//   chat/{pushId}         { uid, name, text, at }
//   rate/{uid}            server time of the user's last chat message (rate limit)
//   bans/{uid}            true = muted by an admin

export type LiveStatus = 'bidding' | 'sold' | 'unsold';
export type ShowState = 'pre' | 'live' | 'break' | 'ended';
export type Role = 'BAT' | 'BOWL' | 'AR' | 'WK';

export const ROLES: { code: Role; label: string }[] = [
    { code: 'BAT', label: 'Batter' },
    { code: 'BOWL', label: 'Bowler' },
    { code: 'AR', label: 'All-rounder' },
    { code: 'WK', label: 'Wicketkeeper' },
];

export interface LiveCurrent {
    /** slug of the name, also the key in live/results */
    pid: string;
    name: string;
    role?: Role | null;
    /** overseas player */
    os?: boolean;
    /** base price, lakhs */
    base: number;
    /** current bid, lakhs (0 = no bid yet) */
    bid: number;
    /** team holding the current bid */
    team?: string | null;
    status: LiveStatus;
    /** number of bids so far */
    n: number;
    /** optional set label, e.g. "Marquee 1" */
    set?: string | null;
    /** server time of the last change (ms) */
    at: number;
}

export interface LiveResult {
    name: string;
    status: 'sold' | 'unsold';
    team?: string | null;
    /** lakhs */
    price?: number | null;
    /** base price, lakhs (for the unsold card) */
    base?: number | null;
    role?: Role | null;
    os?: boolean;
    set?: string | null;
    at: number;
}

export interface LiveTeam {
    /** purse left, lakhs */
    purse: number;
    /** squad size */
    n: number;
    /** overseas players in squad */
    os: number;
}

export interface LiveMeta {
    state: ShowState;
    msg?: string | null;
    chat?: boolean;
    /**
     * Public chat provider for /auction-2027.
     * absent / false = Firebase ChatPanel (default)
     * true = Embedded Chat widget (LiveChatPanel), the backup; ignored without NEXT_PUBLIC_EMBEDDED_CHAT_TOKEN
     */
    widget?: boolean;
    stream?: string | null;
    /** chat slow mode: seconds between one person's messages (absent = CHAT_COOLDOWN_MS) */
    slow?: number | null;
}

export interface LiveState {
    current: LiveCurrent | null;
    results: Record<string, LiveResult>;
    teams: Record<string, LiveTeam>;
    meta: LiveMeta;
}

export interface ChatMessage {
    id: string;
    uid: string;
    name: string;
    text: string;
    at: number;
}

export const CHAT_MAX = 200;
export const CHAT_NAME_MAX = 24;
/** Must match the rate rule in database.rules.json (default when live/meta/slow is unset). */
export const CHAT_COOLDOWN_MS = 3000;
/** Slow-mode choices for the admin, seconds (rules allow 3–120). */
export const CHAT_SLOW_OPTIONS = [3, 10, 30, 60];
/** A new chat account waits this long after joining before its first message (rules: joined/{uid}). */
export const CHAT_JOIN_WAIT_MS = 15_000;
/**
 * Client copies of the rules' link and reserved-name checks, so people get a clear message
 * instead of a refusal. The rules are what actually enforce them.
 */
const TLD = '(com|in|net|org|xyz|io|link|app|ly|me|top|site|online|shop|live|co|gg|info|biz|click)';
export const CHAT_LINK_RE = new RegExp(`(https?:|www\\.|[a-z0-9]\\.${TLD}(/| |$))`, 'i');
export const CHAT_NAME_RESERVED_RE = /(admin|cricmawa|moderator|official)/i;
/** Messages a viewer downloads on join. Each is ~150 bytes. */
export const CHAT_WINDOW = 200;
/** The admin console deletes anything older than the newest CHAT_WINDOW messages this often. */
export const CHAT_PRUNE_MS = 60_000;

export const EMPTY_LIVE: LiveState = { current: null, results: {}, teams: {}, meta: { state: 'pre' } };

/** Coerce whatever RTDB returns into a well-formed LiveState. */
export function normalizeLive(raw: unknown): LiveState {
    const v = raw as Partial<LiveState> | null;
    return {
        current: v?.current?.pid ? (v.current as LiveCurrent) : null,
        results: v?.results ?? {},
        teams: v?.teams ?? {},
        meta: { state: 'pre', ...(v?.meta ?? {}) },
    };
}

// ---- money ------------------------------------------------------------------

export const lakhsToCr = (l: number) => Math.round(l) / 100;
export const crToLakhs = (cr: number) => Math.round(Number(cr) * 100);

/** 50 -> "₹50 L", 125 -> "₹1.25 Cr", 1000 -> "₹10 Cr" */
/**
 * The bid a team is holding right now (lakhs), 0 if none. While a player is on the block the
 * leading team's purse is shown with this set aside; another team bidding releases it, and on
 * "sold" the real deduction (same atomic write that ends the bidding) takes over.
 */
export function heldBid(code: string, c: LiveCurrent | null | undefined): number {
    return c && c.status === 'bidding' && c.team === code && c.n > 0 ? c.bid : 0;
}

/** Purse to show for a team: committed purse minus any bid it's currently holding. */
export function livePurse(code: string, t: LiveTeam | null | undefined, c: LiveCurrent | null | undefined): number | null {
    return t ? t.purse - heldBid(code, c) : null;
}

export function formatLakhs(l: number | null | undefined): string {
    const n = Math.round(Number(l) || 0);
    // a team that bid past its purse: "-₹40 L", not "₹-40 L"
    if (n < 0) return `-${formatLakhs(-n)}`;
    if (n < 100) return `₹${n} L`;
    return `₹${(n / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })} Cr`;
}

/** IPL bid increment at a given bid (lakhs). */
export function increment(bid: number): number {
    if (bid < 100) return 5; // up to ₹1 Cr: +5 L
    if (bid < 200) return 10; // ₹1–2 Cr: +10 L
    if (bid < 300) return 20; // ₹2–3 Cr: +20 L
    return 25; // above ₹3 Cr: +25 L
}

/** What the next bid would be. First bid = base price. */
export const nextBid = (c: Pick<LiveCurrent, 'bid' | 'base' | 'n'>) => (c.n > 0 ? c.bid + increment(c.bid) : c.base);

/** Common base prices, lakhs. */
export const BASE_PRICES = [20, 30, 40, 50, 75, 100, 125, 150, 200];

export const playerId = (name: string) =>
    name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

/** Results newest first. */
export function sortedResults(results: Record<string, LiveResult>) {
    return Object.entries(results)
        .map(([pid, r]) => ({ pid, ...r }))
        .sort((a, b) => (b.at || 0) - (a.at || 0));
}
