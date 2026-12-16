'use client';

// Sold / unsold share cards, drawn on a <canvas> in the admin's browser.
// Zero server cost: no Vercel function, no edge OG render, no Firebase reads, nothing stored.
// Three sizes: 16:9 (YouTube / X), 1:1 (Instagram feed), 9:16 (stories / status).
//
// The canvas is always drawn at the full export size (e.g. 1080x1080) whatever the admin's
// screen is; the on-screen preview is just that PNG scaled down. So a phone and a desktop
// export the exact same file, and nothing can reflow or get cut off.
//
// Two compositions, same visual language (dark navy, one soft team glow, upright heavy type):
//  - no photo   -> the team code, huge and faded, is the backdrop; "SOLD TO" box on the right
//  - with photo -> the player stands centre-right in front of the faded code; the "SOLD TO"
//                  box overlaps his lower body
// Left column: header with rules, accent bar + first name + SURNAME, price in the team colour,
// set chip. Bottom: 2x2 (or 1x4) stat tiles with an accent edge; centred CRICMAWA footer.
//
// Edge cases: long names shrink to fit; web fonts wait max 3 s then fall back; photo without
// CORS fails cleanly to the no-photo layout; Safari without letterSpacing/filter still works.

import { getTeam, type TeamMeta } from './teams';
import { formatLakhs, type Role } from './auction';
import { anton, oswald } from './cardFonts';
import { playerPhoto, photoKeyForName } from '@/components/PlayerAvatar';

export type CardRatio = '16:9' | '1:1' | '9:16';
export const CARD_RATIOS: CardRatio[] = ['16:9', '1:1', '9:16'];
export const CARD_SIZE: Record<CardRatio, [number, number]> = {
    '16:9': [1920, 1080],
    '1:1': [1080, 1080],
    '9:16': [1080, 1920],
};

export interface CardData {
    name: string;
    status: 'sold' | 'unsold';
    team?: string | null;
    /** lakhs */
    price?: number | null;
    /** lakhs */
    base?: number | null;
    role?: Role | null;
    os?: boolean;
    set?: string | null;
    /** official list serial number (auction order) */
    lot?: number | null;
    country?: string | null;
}

const ROLE: Record<string, string> = { BAT: 'Batter', BOWL: 'Bowler', AR: 'All-rounder', WK: 'Wicketkeeper' };
export const BG = '#090d15';
export const WHITE = '#ffffff';
export const MUTED = '#9aa3b2';
const BRAND_GOLD = '#f2b33d';

// ---- team palettes ------------------------------------------------------------------
// box = the big "team name" box (team's main colour); accent = price, chip, highlighted tile,
// header rules (must read on dark navy); sec = "SOLD TO" label, box edge, name bar.

export interface Style {
    glow: string;
    box: string;
    boxInk: string;
    accent: string;
    accentInk: string;
    sec: string;
    secInk: string;
}

const STYLES: Record<string, Style> = {
    CSK: { glow: '#f9cd05', box: '#f9cd05', boxInk: '#0b0b0b', accent: '#f9cd05', accentInk: '#0b0b0b', sec: '#1f5fd1', secInk: WHITE },
    MI: { glow: '#0a5bc4', box: '#0b5cc9', boxInk: WHITE, accent: '#e2b84a', accentInk: '#0b0b0b', sec: '#e2b84a', secInk: '#0b0b0b' },
    KKR: { glow: '#6a35b0', box: '#5b2d9a', boxInk: WHITE, accent: '#f2c94c', accentInk: '#0b0b0b', sec: '#f2c94c', secInk: '#2a1747' },
    SRH: { glow: '#f26522', box: '#f26522', boxInk: '#0b0b0b', accent: '#ff8a1f', accentInk: '#0b0b0b', sec: '#e1251b', secInk: WHITE },
    GT: { glow: '#2f5a96', box: '#d8b76a', boxInk: '#0b0b0b', accent: '#d8b76a', accentInk: '#0b0b0b', sec: '#3d6ba8', secInk: WHITE },
    RR: { glow: '#ea1a85', box: '#ea1a85', boxInk: WHITE, accent: '#ff5fae', accentInk: '#1a0610', sec: '#254aa5', secInk: WHITE },
    PBKS: { glow: '#dd1f2d', box: '#dd1f2d', boxInk: WHITE, accent: '#f5c542', accentInk: '#0b0b0b', sec: '#c0c3c7', secInk: '#0b0b0b' },
    LSG: { glow: '#1e63c4', box: '#1e63c4', boxInk: WHITE, accent: '#ff9a1a', accentInk: '#0b0b0b', sec: '#ff9a1a', secInk: '#0b0b0b' },
    RCB: { glow: '#d0102e', box: '#d0102e', boxInk: WHITE, accent: '#e0bd4c', accentInk: '#0b0b0b', sec: '#e0bd4c', secInk: '#0b0b0b' },
    DC: { glow: '#1f5fd1', box: '#1f5fd1', boxInk: WHITE, accent: '#ff4d55', accentInk: WHITE, sec: '#ef1b23', secInk: WHITE },
};

const UNSOLD_STYLE: Style = { glow: '#5b606a', box: '#e0553f', boxInk: WHITE, accent: '#c9ced6', accentInk: '#0b0b0b', sec: '#4b505a', secInk: WHITE };

export function styleFor(team: TeamMeta | undefined): Style {
    if (!team) return UNSOLD_STYLE;
    return STYLES[team.code] ?? { glow: team.color, box: team.color, boxInk: team.fg, accent: team.accent, accentInk: '#0b0b0b', sec: team.accent, secInk: '#0b0b0b' };
}

// ---- assets -------------------------------------------------------------------

const images = new Map<string, Promise<HTMLImageElement | null>>();

export function loadImage(src: string): Promise<HTMLImageElement | null> {
    let p = images.get(src);
    if (!p) {
        p = new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.decoding = 'async';
            img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
            img.onerror = () => resolve(null);
            img.src = src;
        });
        images.set(src, p);
        // don't cache failures forever (photo may be added later in the day)
        p.then((img) => !img && images.delete(src));
    }
    return p;
}

async function playerImage(name: string) {
    const key = photoKeyForName(name);
    if (!key) return null;
    const src = playerPhoto(key);
    if (src.endsWith('default.svg')) return null;
    return loadImage(src);
}

export interface Fonts {
    /** Anton: surname, price, ghost code */
    head: string;
    /** Inter (heavy): first name, team name, tile values */
    sans: string;
    /** Oswald: spaced labels */
    label: string;
}

let fontsP: Promise<Fonts> | null = null;

export function loadFonts(): Promise<Fonts> {
    fontsP ??= (async () => {
        const inter = getComputedStyle(document.body).getPropertyValue('--font-inter').trim();
        const fonts: Fonts = {
            head: `${anton.style.fontFamily}, Impact, "Arial Narrow", Arial, sans-serif`,
            sans: `${inter ? `${inter}, ` : ''}system-ui, "Segoe UI", Arial, sans-serif`,
            label: `${oswald.style.fontFamily}, "Arial Narrow", Arial, sans-serif`,
        };
        try {
            await Promise.race([
                Promise.all([
                    document.fonts.load(`400 100px ${fonts.head}`),
                    document.fonts.load(`900 60px ${fonts.sans}`),
                    document.fonts.load(`800 60px ${fonts.sans}`),
                    document.fonts.load(`600 40px ${fonts.label}`),
                    document.fonts.load(`700 40px ${fonts.label}`),
                ]),
                new Promise((r) => setTimeout(r, 3000)),
            ]);
        } catch {
            /* system fonts */
        }
        return fonts;
    })();
    return fontsP;
}

// ---- helpers ------------------------------------------------------------------------

export type Ctx = CanvasRenderingContext2D;
export const rad = (deg: number) => (deg * Math.PI) / 180;

export function track(ctx: Ctx, px: number) {
    if ('letterSpacing' in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = `${px}px`;
}

export const tw = (ctx: Ctx, s: string) => ctx.measureText(s).width;

/** Set font, shrinking from `size` until `text` fits `maxW`. Returns the size used. */
export function fit(ctx: Ctx, text: string, weight: number, family: string, size: number, maxW: number, trackEm = 0, min = size * 0.4) {
    let s = size;
    for (;;) {
        ctx.font = `${weight} ${s}px ${family}`;
        track(ctx, trackEm * s);
        if (tw(ctx, text) <= maxW || s <= min) return s;
        s = Math.max(min, s - Math.max(1, s * 0.03));
    }
}

function rgb(hex: string): [number, number, number] {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const rgba = (hex: string, a: number) => `rgba(${rgb(hex).join(', ')}, ${a})`;

export function mix(a: string, b: string, t: number) {
    const x = rgb(a);
    const y = rgb(b);
    return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

/** Parallelogram: top edge shifted right by `slant`. Optional rounded corners. */
export function para(ctx: Ctx, x: number, y: number, w: number, h: number, slant: number, r = 0) {
    const p: [number, number][] = [
        [x + slant, y],
        [x + w + slant, y],
        [x + w, y + h],
        [x, y + h],
    ];
    ctx.beginPath();
    if (!r) {
        ctx.moveTo(...p[0]);
        p.slice(1).forEach((q) => ctx.lineTo(...q));
        ctx.closePath();
        return;
    }
    // rounded: arcTo through each corner
    const mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    ctx.moveTo(...mid(p[3], p[0]));
    for (let i = 0; i < 4; i++) {
        const c = p[i];
        const n = p[(i + 1) % 4];
        ctx.arcTo(c[0], c[1], n[0], n[1], r);
    }
    ctx.closePath();
}

/** "₹14.25 Cr" -> ["₹14.25", "CR"] */
function splitMoney(s: string): [string, string] {
    const m = /^(.*?)\s+(Cr|L)$/.exec(s);
    return m ? [m[1], m[2].toUpperCase()] : [s, ''];
}

// ---- layout ----------------------------------------------------------------------

interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}

interface Layout {
    /** label/UI scale */
    k: number;
    headerY: number;
    /** name column: left, top, width (and width when a photo shares the space) */
    col: { x: number; top: number; w: number; wPhoto: number };
    first: number;
    surname: number;
    price: number;
    /** faded team code: right edge, baseline, max size, max width */
    ghost: { r: number; base: number; size: number; maxW: number };
    glow: { x: number; y: number; r: number };
    photo: Box;
    /** sold-to block: left, right, label top, box top, box height */
    sold: { x: number; r: number; labelY: number; boxY: number; boxH: number };
    stats: { x: number; y: number; w: number; cols: number; rowH: number; gap: number };
    footY: number;
}

const LAYOUTS: Record<CardRatio, Layout> = {
    '16:9': {
        k: 1.25,
        headerY: 84,
        col: { x: 120, top: 150, w: 820, wPhoto: 700 },
        first: 64,
        surname: 210,
        price: 170,
        ghost: { r: 1960, base: 600, size: 560, maxW: 980 },
        glow: { x: 1600, y: 260, r: 1100 },
        photo: { x: 800, y: 110, w: 640, h: 700 },
        sold: { x: 1250, r: 1830, labelY: 452, boxY: 520, boxH: 190 },
        stats: { x: 120, y: 790, w: 1690, cols: 4, rowH: 118, gap: 26 },
        footY: 1012,
    },
    '1:1': {
        k: 1,
        headerY: 76,
        col: { x: 92, top: 140, w: 560, wPhoto: 470 },
        first: 50,
        surname: 168,
        price: 140,
        ghost: { r: 1110, base: 520, size: 470, maxW: 640 },
        glow: { x: 900, y: 220, r: 760 },
        photo: { x: 500, y: 96, w: 520, h: 680 },
        sold: { x: 540, r: 1040, labelY: 472, boxY: 534, boxH: 150 },
        stats: { x: 64, y: 752, w: 952, cols: 2, rowH: 104, gap: 22 },
        footY: 1030,
    },
    '9:16': {
        k: 1.15,
        headerY: 110,
        col: { x: 92, top: 190, w: 900, wPhoto: 900 },
        first: 66,
        surname: 220,
        price: 176,
        ghost: { r: 1110, base: 1180, size: 620, maxW: 1000 },
        glow: { x: 860, y: 860, r: 1000 },
        photo: { x: 180, y: 700, w: 800, h: 840 },
        sold: { x: 420, r: 1030, labelY: 1236, boxY: 1306, boxH: 180 },
        stats: { x: 64, y: 1530, w: 952, cols: 2, rowH: 128, gap: 24 },
        footY: 1858,
    },
};

// ---- render ------------------------------------------------------------------------

// Rendered cards, kept for this browser session: reopening a player's card (or revisiting one
// from the results list) is instant. Bounded so a long auction can't eat memory.
const rendered = new Map<string, Promise<Blob>>();
const MAX_CACHED = 48;

export function renderResultCard(d: CardData, ratio: CardRatio): Promise<Blob> {
    const key = `${ratio}|${JSON.stringify(d)}`;
    let p = rendered.get(key);
    if (!p) {
        p = draw(d, ratio);
        rendered.set(key, p);
        p.catch(() => rendered.delete(key));
        while (rendered.size > MAX_CACHED) rendered.delete(rendered.keys().next().value!);
    }
    return p;
}

async function draw(d: CardData, ratio: CardRatio): Promise<Blob> {
    const [W, H] = CARD_SIZE[ratio];
    const L = LAYOUTS[ratio];
    const [f, img, logo] = await Promise.all([loadFonts(), playerImage(d.name), loadImage('/images/cricmawa_logo.png')]);
    const sold = d.status === 'sold' && Boolean(d.team);
    const team: TeamMeta | undefined = sold ? getTeam(d.team!) : undefined;
    const S = styleFor(team);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.textBaseline = 'alphabetic';

    // 1. dark navy + one soft team glow (top-right) + faint dots in the lower corners
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(L.glow.x, L.glow.y, 0, L.glow.x, L.glow.y, L.glow.r);
    g.addColorStop(0, rgba(S.glow, sold ? 0.42 : 0.3));
    g.addColorStop(0.5, rgba(S.glow, sold ? 0.12 : 0.08));
    g.addColorStop(1, rgba(S.glow, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    dots(ctx, W, H, L.k);

    // 2. faded team code (UNSOLD when unsold)
    ghost(ctx, sold ? team!.code : 'UNSOLD', L, S, f, Boolean(img));

    // 3. player (photo layout)
    if (img) player(ctx, img, L, sold);

    // 4. header, name column, sold-to block, stats, footer
    header(ctx, W, L.k, L.headerY, S, f, ['IPL 2027 AUCTION', d.lot ? `LOT ${String(d.lot).padStart(3, '0')}` : null].filter(Boolean).join('   ·   '));
    nameColumn(ctx, d, L, S, f, sold, Boolean(img));
    soldBlock(ctx, L, S, f, sold, team);
    stats(ctx, d, L, S, f, sold);
    footer(ctx, W, L.k, L.footY, S, f, logo);

    return new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the image'))), 'image/png')
    );
}

export function dots(ctx: Ctx, W: number, H: number, k: number) {
    const step = 16 * k;
    for (const [cx, cy] of [
        [0, H],
        [W, H],
    ]) {
        const R = Math.min(W, H) * 0.45;
        for (let y = H - R; y < H; y += step)
            for (let x = cx === 0 ? 0 : W - R; x < (cx === 0 ? R : W); x += step) {
                const d = Math.hypot(x - cx, y - cy) / R;
                if (d >= 1) continue;
                ctx.fillStyle = `rgba(90,130,200,${0.16 * (1 - d)})`;
                ctx.beginPath();
                ctx.arc(x, y, 1.6 * k, 0, Math.PI * 2);
                ctx.fill();
            }
    }
}

function ghost(ctx: Ctx, word: string, L: Layout, S: Style, f: Fonts, withPhoto: boolean) {
    const { r, base, size, maxW } = L.ghost;
    ctx.save();
    fit(ctx, word, 400, f.head, size, maxW, 0, 80);
    ctx.textAlign = 'right';
    ctx.fillStyle = rgba(S.glow, withPhoto ? 0.16 : 0.2);
    ctx.fillText(word, r, base);
    ctx.lineWidth = 2.5 * L.k;
    ctx.strokeStyle = rgba(mix(S.glow, '#ffffff', 0.25), withPhoto ? 0.22 : 0.3);
    ctx.strokeText(word, r, base);
    ctx.restore();
}

function player(ctx: Ctx, img: HTMLImageElement, L: Layout, sold: boolean) {
    const b = L.photo;
    // fill the box height (head near the header), centred on the box; only very wide
    // photos are limited by width
    let s = b.h / img.naturalHeight;
    if (img.naturalWidth * s > b.w * 1.4) s = (b.w * 1.4) / img.naturalWidth;
    const w = img.naturalWidth * s;
    const h = img.naturalHeight * s;
    const cw = Math.max(b.w, w);
    const c = document.createElement('canvas');
    c.width = Math.round(cw);
    c.height = Math.round(b.h);
    const o = c.getContext('2d')!;
    if (!sold && 'filter' in o) o.filter = 'grayscale(1) contrast(1.05)';
    o.drawImage(img, (cw - w) / 2, b.h - h, w, h);
    o.filter = 'none';
    // fade the bottom into the background, above the stats
    o.globalCompositeOperation = 'destination-in';
    const fade = o.createLinearGradient(0, b.h * 0.72, 0, b.h);
    fade.addColorStop(0, 'rgba(0,0,0,1)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    o.fillStyle = fade;
    o.fillRect(0, 0, cw, b.h);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 40 * L.k;
    ctx.drawImage(c, b.x + b.w / 2 - cw / 2, b.y);
    ctx.restore();
}

/** "──  IPL 2027 AUCTION  ·  LOT 001  ──" centred, slightly italic. */
export function header(ctx: Ctx, W: number, k: number, y: number, S: Style, f: Fonts, text: string) {
    ctx.save();
    const size = fit(ctx, text, 600, f.label, 30 * k, W * 0.62, 0.22);
    const w = tw(ctx, text) - size * 0.22;
    ctx.translate(W / 2, y);
    ctx.transform(1, 0, Math.tan(rad(-10)), 1, 0, 0);
    ctx.textAlign = 'center';
    ctx.fillStyle = WHITE;
    ctx.fillText(text, size * 0.11, 0);
    ctx.restore();
    track(ctx, 0);
    const gap = 34 * k;
    const len = 70 * k;
    ctx.fillStyle = S.accent;
    ctx.fillRect(W / 2 - w / 2 - gap - len, y - size * 0.36, len, 3 * k);
    ctx.fillRect(W / 2 + w / 2 + gap, y - size * 0.36, len, 3 * k);
}

function nameColumn(ctx: Ctx, d: CardData, L: Layout, S: Style, f: Fonts, sold: boolean, withPhoto: boolean) {
    const k = L.k;
    const { x, top } = L.col;
    const w = withPhoto ? L.col.wPhoto : L.col.w;
    const words = d.name.trim().toUpperCase().split(/\s+/).filter(Boolean);
    const surname = words.length > 1 ? words[words.length - 1] : (words[0] ?? '');
    const given = words.length > 1 ? words.slice(0, -1).join(' ') : '';
    ctx.textAlign = 'left';
    let y = top;
    const barTop = y;

    if (given) {
        const s = fit(ctx, given, 800, f.sans, L.first, w, 0.01);
        y += s * 0.95;
        ctx.fillStyle = WHITE;
        ctx.fillText(given, x, y);
        track(ctx, 0);
        y += 8 * k;
    }
    const sS = fit(ctx, surname, 400, f.head, L.surname, w, 0.004);
    y += sS * 0.9;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 18 * k;
    ctx.fillStyle = WHITE;
    ctx.fillText(surname, x - sS * 0.02, y);
    ctx.restore();
    track(ctx, 0);

    // slanted accent bar beside the name
    ctx.fillStyle = S.sec;
    const barX = x - 40 * k;
    const barH = y - barTop + 4 * k;
    para(ctx, barX, barTop, 8 * k, barH, barH * 0.08);
    ctx.fill();

    // price in the team accent (soft vertical sheen), unit smaller
    const money = sold ? formatLakhs(d.price) : d.base ? formatLakhs(d.base) : '—';
    const [amount, unit] = splitMoney(money);
    let pS = L.price;
    const pw = (s: number) => {
        ctx.font = `400 ${s}px ${f.head}`;
        const a = tw(ctx, amount);
        ctx.font = `400 ${s * 0.62}px ${f.head}`;
        return a + (unit ? s * 0.12 + tw(ctx, unit) : 0);
    };
    while (pS > 40 && pw(pS) > w) pS -= 4;
    y += 22 * k + pS * 0.92;
    const col = sold ? S.accent : '#c9ced6';
    const sheen = ctx.createLinearGradient(0, y - pS * 0.85, 0, y);
    sheen.addColorStop(0, mix(col, '#ffffff', 0.25));
    sheen.addColorStop(1, mix(col, '#000000', 0.12));
    ctx.fillStyle = sheen;
    ctx.font = `400 ${pS}px ${f.head}`;
    ctx.fillText(amount, x, y);
    const aw = tw(ctx, amount);
    if (unit) {
        ctx.font = `400 ${pS * 0.62}px ${f.head}`;
        ctx.fillText(unit, x + aw + pS * 0.12, y);
    }

    // set chip (accent parallelogram, dark italic text)
    const chip = (d.set ? d.set.replace(' · ', ' - ') : d.role ? ROLE[d.role] : 'IPL 2027 Auction').toUpperCase();
    let cs = 28 * k;
    ctx.font = `800 ${cs}px ${f.sans}`;
    track(ctx, cs * 0.02);
    while (cs > 14 && tw(ctx, chip) + cs * 2 > w) {
        cs -= 1;
        ctx.font = `800 ${cs}px ${f.sans}`;
        track(ctx, cs * 0.02);
    }
    const ch = cs * 2;
    const cw = tw(ctx, chip) + cs * 1.4;
    const cy = y + 28 * k;
    ctx.save();
    ctx.shadowColor = rgba(S.accent, 0.35);
    ctx.shadowBlur = 24 * k;
    ctx.fillStyle = S.accent;
    para(ctx, x - 6 * k, cy, cw, ch, ch * 0.3, 4 * k);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(x + cs * 0.75, cy + ch * 0.7);
    ctx.transform(1, 0, Math.tan(rad(-10)), 1, 0, 0);
    ctx.fillStyle = S.accentInk;
    ctx.fillText(chip, 0, 0);
    ctx.restore();
    track(ctx, 0);
}

/** "SOLD TO" label + big team box (unsold: "NO BIDS" + UNSOLD box). */
function soldBlock(ctx: Ctx, L: Layout, S: Style, f: Fonts, sold: boolean, team: TeamMeta | undefined) {
    const k = L.k;
    const { x, r, labelY, boxY, boxH } = L.sold;
    const slant = boxH * 0.22;
    const bw = r - x - slant;

    // label
    const label = sold ? 'SOLD TO' : 'NO BIDS';
    const ls = 30 * k;
    ctx.font = `800 ${ls}px ${f.sans}`;
    track(ctx, ls * 0.12);
    const lw = tw(ctx, label) + ls * 1.6;
    const lh = ls * 1.75;
    const lx = r - lw - slant * 0.9;
    ctx.fillStyle = S.sec;
    para(ctx, lx, labelY, lw, lh, lh * 0.3, 3 * k);
    ctx.fill();
    ctx.save();
    ctx.translate(lx + lh * 0.3 / 2 + ls * 0.8, labelY + lh * 0.7);
    ctx.transform(1, 0, Math.tan(rad(-10)), 1, 0, 0);
    ctx.fillStyle = S.secInk;
    ctx.textAlign = 'left';
    ctx.fillText(label, 0, 0);
    ctx.restore();
    track(ctx, 0);

    // box with a contrasting edge sliver on the left
    ctx.save();
    ctx.shadowColor = rgba(S.box, 0.45);
    ctx.shadowBlur = 40 * k;
    ctx.fillStyle = S.box;
    para(ctx, x, boxY, bw, boxH, slant, 4 * k);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = S.sec;
    para(ctx, x - 16 * k, boxY, 12 * k, boxH, slant, 2 * k);
    ctx.fill();

    // team name: one or two lines, heavy, centred in the box
    const name = sold ? team!.name.toUpperCase() : 'UNSOLD';
    const words = name.split(' ');
    const half = Math.ceil(words.length / 2);
    const lines = words.length > 2 ? [words.slice(0, half).join(' '), words.slice(half).join(' ')] : words.length === 2 && sold ? [words.join(' ')] : [name];
    const inner = bw - 70 * k;
    const maxH = boxH * 0.8;
    let s = Math.min(78 * k, maxH / (lines.length * 0.98));
    const widest = () => Math.max(...lines.map((l) => tw(ctx, l)));
    ctx.font = `900 ${s}px ${f.sans}`;
    track(ctx, -s * 0.01);
    while (s > 20 && widest() > inner) {
        s -= 2;
        ctx.font = `900 ${s}px ${f.sans}`;
        track(ctx, -s * 0.01);
    }
    // two-word names that are too small on one line: split them
    if (lines.length === 1 && words.length === 2 && s < 56 * k) {
        lines.splice(0, 1, words[0], words[1]);
        s = Math.min(78 * k, maxH / 1.96);
        ctx.font = `900 ${s}px ${f.sans}`;
        while (s > 20 && widest() > inner) {
            s -= 2;
            ctx.font = `900 ${s}px ${f.sans}`;
        }
    }
    ctx.fillStyle = S.boxInk;
    ctx.textAlign = 'center';
    const cx = x + slant / 2 + bw / 2;
    const lineH = s * 0.98;
    const startY = boxY + boxH / 2 - (lineH * lines.length) / 2 + s * 0.8;
    lines.forEach((l, i) => ctx.fillText(l, cx, startY + i * lineH));
    track(ctx, 0);
    ctx.textAlign = 'left';
}

function stats(ctx: Ctx, d: CardData, L: Layout, S: Style, f: Fonts, sold: boolean) {
    const premium = sold && d.base && d.price ? d.price / d.base : 0;
    const cells: Tile[] = [
        { k: 'ROLE', v: d.role ? ROLE[d.role].toUpperCase() : '—' },
        { k: 'BASE PRICE', v: d.base ? formatLakhs(d.base).toUpperCase() : '—' },
        sold
            ? { k: 'OVER BASE', v: premium >= 1.05 ? `${premium >= 10 ? Math.round(premium) : premium.toFixed(1).replace(/\.0$/, '')}× BASE` : 'AT BASE', hot: true }
            : { k: 'STATUS', v: 'BACK TO POOL', hot: true },
        { k: 'FROM', v: (d.country || (d.os ? 'Overseas' : 'India')).toUpperCase() },
    ];
    tiles(ctx, cells, L.stats, L.k, S, f);
}

export interface Tile {
    k: string;
    v: string;
    hot?: boolean;
}

/** Row(s) of slanted stat tiles with an accent edge; `hot` = filled with the team accent. */
export function tiles(ctx: Ctx, cells: Tile[], box: { x: number; y: number; w: number; cols: number; rowH: number; gap: number }, k: number, S: Style, f: Fonts) {
    const { x, y, w, cols, rowH, gap } = box;
    const cw = (w - gap * (cols - 1)) / cols;
    const slant = rowH * 0.12;
    cells.forEach((c, i) => {
        const tx0 = x + (i % cols) * (cw + gap);
        const ty = y + Math.floor(i / cols) * (rowH + gap);
        const tileW = cw - slant;
        if (c.hot) {
            ctx.save();
            ctx.shadowColor = rgba(S.accent, 0.3);
            ctx.shadowBlur = 24 * k;
            ctx.fillStyle = S.accent;
            para(ctx, tx0, ty, tileW, rowH, slant, 8 * k);
            ctx.fill();
            ctx.restore();
        } else {
            ctx.fillStyle = 'rgba(18,24,36,0.88)';
            para(ctx, tx0, ty, tileW, rowH, slant, 8 * k);
            ctx.fill();
            ctx.lineWidth = 1.5 * k;
            ctx.strokeStyle = 'rgba(255,255,255,0.14)';
            ctx.stroke();
        }
        // accent edge
        ctx.fillStyle = c.hot ? S.sec : i % 2 ? S.sec : S.accent;
        para(ctx, tx0 + 2 * k, ty, 10 * k, rowH, slant, 3 * k);
        ctx.fill();

        const tx = tx0 + slant + 40 * k;
        ctx.textAlign = 'left';
        ctx.font = `600 ${21 * k}px ${f.label}`;
        track(ctx, 21 * k * 0.2);
        ctx.fillStyle = c.hot ? rgba(S.accentInk === WHITE ? '#ffffff' : '#000000', 0.7) : MUTED;
        ctx.fillText(c.k, tx, ty + rowH * 0.38);
        fit(ctx, c.v, 800, f.sans, Math.min(rowH * 0.36, 44 * k), tileW - (tx - tx0) - 10 * k, 0, 14);
        ctx.fillStyle = c.hot ? S.accentInk : WHITE;
        ctx.fillText(c.v, tx, ty + rowH * 0.8);
        track(ctx, 0);
    });
}

/** Centred "── [logo] CRICMAWA ──". */
export function footer(ctx: Ctx, W: number, k: number, y: number, S: Style, f: Fonts, logo: HTMLImageElement | null) {
    const size = 34 * k;
    ctx.font = `600 ${size}px ${f.label}`;
    track(ctx, size * 0.2);
    const cw = tw(ctx, 'CRIC');
    const mw = tw(ctx, 'MAWA') - size * 0.2;
    const logoS = logo ? 48 * k : 0;
    const total = logoS + (logo ? 16 * k : 0) + cw + mw;
    let x = W / 2 - total / 2;
    if (logo) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x + logoS / 2, y - size * 0.36, logoS / 2, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(logo, x, y - size * 0.36 - logoS / 2, logoS, logoS);
        ctx.restore();
        x += logoS + 16 * k;
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = WHITE;
    ctx.fillText('CRIC', x, y);
    ctx.fillStyle = BRAND_GOLD;
    ctx.fillText('MAWA', x + cw, y);
    track(ctx, 0);
    const gap = 40 * k;
    const len = Math.min(300 * k, W / 2 - total / 2 - gap - 60 * k);
    ctx.fillStyle = rgba(S.accent, 0.75);
    ctx.fillRect(W / 2 - total / 2 - gap - len, y - size * 0.36, len, 2 * k);
    ctx.fillRect(W / 2 + total / 2 + gap, y - size * 0.36, len, 2 * k);
}

// ---- share text -------------------------------------------------------------------

const SOLD_EMOJI = ['🔥', '💰', '🚀', '💸', '🤑', '🏏', '⚡', '🎉', '👑', '💥', '🙌', '🤯', '🥳', '💪'];
const UNSOLD_EMOJI = ['😶', '💔', '😬', '🙁', '🥶', '😮', '🫤', '👀', '😕', '🤐'];

export function randomEmoji(status: 'sold' | 'unsold') {
    const list = status === 'sold' ? SOLD_EMOJI : UNSOLD_EMOJI;
    return list[Math.floor(Math.random() * list.length)];
}

/** "Bevon Jacobs SOLD to Chennai Super Kings for ₹4.25 Cr 🔥 #IPLAuction2027 #cricmawa" */
export function shareText(d: CardData, emoji: string) {
    const tags = '#IPLAuction2027 #cricmawa';
    if (d.status === 'sold' && d.team) {
        const team = getTeam(d.team)?.name ?? d.team;
        return `${d.name} SOLD to ${team} for ${formatLakhs(d.price)} ${emoji} ${tags}`;
    }
    return `${d.name} goes UNSOLD${d.base ? ` (base ${formatLakhs(d.base)})` : ''} ${emoji} ${tags}`;
}

export function cardFileName(d: CardData, ratio: CardRatio) {
    const slug = d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'player';
    return `cricmawa-${slug}-${d.status}${d.team ? `-${d.team.toLowerCase()}` : ''}-${ratio.replace(':', 'x')}.png`;
}
