'use client';

// Sold / unsold share cards, drawn on a <canvas> in the admin's browser.
// Zero server cost: no Vercel function, no edge OG render, no Firebase reads.
// Three sizes: 16:9 (YouTube / X), 1:1 (Instagram feed), 9:16 (stories / status).
//
// Edge cases handled:
//  - no photo, or photo fails to load  -> drawn silhouette (no SVG-to-canvas quirks)
//  - long names                        -> 1 line, shrinking; then 2 lines; then shrink more
//  - web fonts not loaded yet          -> waits (max 3 s), then falls back to system fonts
//  - Safari without ctx.filter / letterSpacing / roundRect -> skipped or polyfilled
//  - cross-origin photo without CORS   -> loaded with crossOrigin=anonymous, so it fails cleanly and
//                                         falls back to the silhouette instead of tainting the canvas

import { getTeam, type TeamMeta } from './teams';
import { formatLakhs, type Role } from './auction';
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
}

const BG = '#0a0b0d';
const FG = '#ecedee';
const MUTED = '#8b919a';
const GOLD = '#f2b33d';
const ROLE: Record<string, string> = { BAT: 'Batter', BOWL: 'Bowler', AR: 'All-rounder', WK: 'Wicketkeeper' };

// ---- assets -------------------------------------------------------------------

const images = new Map<string, Promise<HTMLImageElement | null>>();

function loadImage(src: string): Promise<HTMLImageElement | null> {
    const key = src;
    let p = images.get(key);
    if (!p) {
        p = new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.decoding = 'async';
            img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
            img.onerror = () => resolve(null);
            img.src = src;
        });
        images.set(key, p);
        // don't cache failures forever (photo may be added later in the day)
        p.then((img) => !img && images.delete(key));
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

interface Fonts {
    display: string;
    body: string;
}

let fontsP: Promise<Fonts> | null = null;

/** next/font hashes family names: read them from the CSS variables set on <body>. */
function loadFonts(): Promise<Fonts> {
    fontsP ??= (async () => {
        const css = getComputedStyle(document.body);
        const display = css.getPropertyValue('--font-barlow').trim() || '"Arial Narrow", Arial';
        const body = css.getPropertyValue('--font-inter').trim() || 'system-ui, Arial';
        const fonts: Fonts = { display: `${display}, "Arial Narrow", Arial, sans-serif`, body: `${body}, system-ui, Arial, sans-serif` };
        try {
            await Promise.race([
                Promise.all([
                    document.fonts.load(`700 100px ${fonts.display}`),
                    document.fonts.load(`600 40px ${fonts.body}`),
                    document.fonts.load(`500 40px ${fonts.body}`),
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

// ---- drawing helpers -------------------------------------------------------------

type Ctx = CanvasRenderingContext2D;

function rrect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, w, h, r);
        return;
    }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

function spacing(ctx: Ctx, px: number) {
    if ('letterSpacing' in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = `${px}px`;
}

/** Width of text including letter spacing (measureText already accounts for it where supported). */
const width = (ctx: Ctx, s: string) => ctx.measureText(s).width;

function wrap(ctx: Ctx, words: string[], maxW: number): string[] {
    const lines: string[] = [];
    let line = '';
    for (const w of words) {
        const next = line ? `${line} ${w}` : w;
        if (line && width(ctx, next) > maxW) {
            lines.push(line);
            line = w;
        } else line = next;
    }
    if (line) lines.push(line);
    return lines;
}

/** Set `weight size family` + letter spacing, shrinking size until `text` fits maxW. */
function fitLine(ctx: Ctx, text: string, weight: number, size: number, family: string, track: number, maxW: number) {
    let s = size;
    for (;;) {
        ctx.font = `${weight} ${s}px ${family}`;
        spacing(ctx, track * (s / size));
        if (width(ctx, text) <= maxW || s <= size * 0.6) return;
        s -= 1;
    }
}

/** Biggest font size (and line split) that fits the name in maxW, at most 2 lines. */
function fitName(ctx: Ctx, family: string, text: string, maxW: number, max: number) {
    const words = text.split(/\s+/).filter(Boolean);
    const set = (size: number) => (ctx.font = `700 ${size}px ${family}`);
    // 1) one line, down to 72% of max
    for (let s = max; s >= max * 0.72; s -= 4) {
        set(s);
        if (width(ctx, text) <= maxW) return { size: s, lines: [text] };
    }
    // 2) two lines, from max down
    for (let s = max; s >= 24; s -= 4) {
        set(s);
        const lines = wrap(ctx, words, maxW);
        if (lines.length <= 2 && lines.every((l) => width(ctx, l) <= maxW)) return { size: s, lines };
    }
    set(24);
    return { size: 24, lines: [text] };
}

/** Silhouette when there is no photo. Fits (cx, bottom, size). */
function silhouette(ctx: Ctx, cx: number, bottom: number, size: number, color: string) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, bottom - size * 0.62, size * 0.19, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - size * 0.36, bottom);
    ctx.bezierCurveTo(cx - size * 0.36, bottom - size * 0.3, cx - size * 0.2, bottom - size * 0.4, cx, bottom - size * 0.4);
    ctx.bezierCurveTo(cx + size * 0.2, bottom - size * 0.4, cx + size * 0.36, bottom - size * 0.3, cx + size * 0.36, bottom);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}

/**
 * Player cut-out (or photo) standing on the bottom of `box`, faded out at the edges
 * named in `fade` so it melts into the background.
 */
function drawPlayer(ctx: Ctx, img: HTMLImageElement | null, box: Box, fade: { bottom: number; left?: number }, grey: boolean) {
    const off = document.createElement('canvas');
    off.width = Math.round(box.w);
    off.height = Math.round(box.h);
    const o = off.getContext('2d')!;
    if (img) {
        // contain, anchored bottom-centre (cut-outs stand on the edge)
        const s = Math.min(box.w / img.naturalWidth, box.h / img.naturalHeight);
        const w = img.naturalWidth * s;
        const h = img.naturalHeight * s;
        if (grey && 'filter' in o) o.filter = 'grayscale(1) brightness(0.8)';
        o.drawImage(img, (box.w - w) / 2, box.h - h, w, h);
        o.filter = 'none';
    } else {
        silhouette(o, box.w / 2, box.h, Math.min(box.w, box.h) * 0.95, 'rgba(255,255,255,0.045)');
    }
    // fade masks
    o.globalCompositeOperation = 'destination-in';
    if (fade.bottom > 0) {
        const g = o.createLinearGradient(0, box.h - fade.bottom, 0, box.h);
        g.addColorStop(0, 'rgba(0,0,0,1)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        o.fillStyle = g;
        o.fillRect(0, 0, box.w, box.h);
    }
    if (fade.left) {
        const g = o.createLinearGradient(0, 0, fade.left, 0);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(0,0,0,1)');
        o.fillStyle = g;
        o.fillRect(0, 0, box.w, box.h);
    }
    ctx.drawImage(off, box.x, box.y);
}

// ---- layout ----------------------------------------------------------------------

interface Layout {
    photo: Box;
    fade: { bottom: number; left?: number };
    glow: { x: number; y: number; r: number };
    /** text column */
    text: Box;
    align: 'left' | 'center';
    /** middle: centre the text block in `text`; bottom: sit on its bottom edge (grows upward) */
    valign: 'middle' | 'bottom';
    /** base unit, px */
    u: number;
    name: number;
    price: number;
    footerY: number;
    /** huge faint word behind the player */
    ghost: { x: number; y: number; size: number };
}

const LAYOUTS: Record<CardRatio, Layout> = {
    '16:9': {
        photo: { x: 900, y: 70, w: 1020, h: 1010 },
        fade: { bottom: 220, left: 200 },
        glow: { x: 1420, y: 560, r: 760 },
        text: { x: 110, y: 110, w: 820, h: 780 },
        align: 'left',
        valign: 'middle',
        u: 1,
        name: 150,
        price: 170,
        footerY: 1000,
        ghost: { x: 1420, y: 760, size: 560 },
    },
    '1:1': {
        photo: { x: 400, y: 150, w: 700, h: 930 },
        fade: { bottom: 240, left: 220 },
        glow: { x: 800, y: 520, r: 600 },
        text: { x: 72, y: 80, w: 580, h: 820 },
        align: 'left',
        valign: 'middle',
        u: 0.82,
        name: 112,
        price: 124,
        footerY: 1006,
        ghost: { x: 790, y: 690, size: 420 },
    },
    '9:16': {
        photo: { x: 40, y: 110, w: 1000, h: 1000 },
        fade: { bottom: 300 },
        glow: { x: 540, y: 600, r: 720 },
        text: { x: 70, y: 1040, w: 940, h: 740 },
        align: 'center',
        valign: 'bottom',
        u: 1,
        name: 150,
        price: 170,
        footerY: 1850,
        ghost: { x: 540, y: 760, size: 520 },
    },
};

// ---- render ------------------------------------------------------------------------

export async function renderResultCard(d: CardData, ratio: CardRatio): Promise<Blob> {
    const [W, H] = CARD_SIZE[ratio];
    const L = LAYOUTS[ratio];
    const [fonts, img, logo] = await Promise.all([loadFonts(), playerImage(d.name), loadImage('/images/cricmawa_logo.png')]);
    const sold = d.status === 'sold' && Boolean(d.team);
    const team: TeamMeta | undefined = sold ? getTeam(d.team!) : undefined;
    const accent = team?.accent ?? MUTED;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.textBaseline = 'alphabetic';

    // Background + team glow
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    const glowColor = team?.color ?? '#2b3038';
    // bright brand colours (CSK yellow, SRH orange) would wash the card out at full strength
    const k = sold ? (luminance(glowColor) > 0.45 ? 0.5 : 0.8) : 0.6;
    const glow = ctx.createRadialGradient(L.glow.x, L.glow.y, 0, L.glow.x, L.glow.y, L.glow.r);
    glow.addColorStop(0, hexA(glowColor, 0.85 * k));
    glow.addColorStop(0.55, hexA(glowColor, 0.26 * k));
    glow.addColorStop(1, hexA(team?.color ?? '#2b3038', 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Ghost word (team code / UNSOLD) behind the player
    ctx.save();
    ctx.font = `700 ${L.ghost.size}px ${fonts.display}`;
    ctx.textAlign = 'center';
    spacing(ctx, 0);
    const ghost = sold ? team!.code : 'UNSOLD';
    let gs = L.ghost.size;
    const ghostMax = 2 * Math.min(L.ghost.x, W - L.ghost.x) * 0.94; // centred on x: keep both sides inside
    while (gs > 80 && width(ctx, ghost) > ghostMax) {
        gs -= 20;
        ctx.font = `700 ${gs}px ${fonts.display}`;
    }
    ctx.lineWidth = 3;
    ctx.strokeStyle = hexA(sold ? team!.accent : '#ffffff', 0.2);
    ctx.strokeText(ghost, L.ghost.x, L.ghost.y);
    ctx.restore();

    // Player
    drawPlayer(ctx, img, L.photo, L.fade, !sold);

    // Text column readability over the photo (square layout overlaps)
    if (ratio === '1:1') {
        const g = ctx.createLinearGradient(L.text.x + L.text.w - 120, 0, L.text.x + L.text.w + 160, 0);
        g.addColorStop(0, hexA(BG, 0.85));
        g.addColorStop(1, hexA(BG, 0));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, L.text.x + L.text.w + 160, H);
    }

    // ---- text block (measure, then draw) ----
    const u = L.u;
    const tx = L.align === 'center' ? L.text.x + L.text.w / 2 : L.text.x;
    ctx.textAlign = L.align;

    const kicker = ['IPL 2027 Auction', d.set].filter(Boolean).join('  ·  ').toUpperCase();
    // Shrink the name until the whole block fits its box (long two-line names on 9:16 would
    // otherwise run into the watermark). Fixed parts of the block are ~ (total - name) tall.
    const FIXED = (30 + 28 + 64 + 26 + 18 + 34 + 44 + 4 + 34 + 30 + 8 + 30 + 60) * u + L.price * u * 0.86;
    let fit = fitName(ctx, fonts.display, d.name.toUpperCase(), L.text.w, L.name);
    for (let max = L.name - 10; max >= 50 && FIXED + fit.size * 0.92 * fit.lines.length > L.text.h; max -= 10) {
        fit = fitName(ctx, fonts.display, d.name.toUpperCase(), L.text.w, max);
    }
    const nameLH = fit.size * 0.92;
    const meta = [d.role ? ROLE[d.role] : null, d.os ? 'Overseas' : null, d.base ? `Base ${formatLakhs(d.base)}` : null]
        .filter(Boolean)
        .join('   ·   ')
        .toUpperCase();
    const priceText = sold ? formatLakhs(d.price) : d.base ? formatLakhs(d.base) : '—';

    const blocks: { h: number; draw: (y: number) => void }[] = [];
    const gap = (h: number) => blocks.push({ h: h * u, draw: () => {} });

    // kicker
    blocks.push({
        h: 30 * u,
        draw: (y) => {
            fitLine(ctx, kicker, 600, 26 * u, fonts.body, 6 * u, L.text.w);
            ctx.fillStyle = MUTED;
            ctx.fillText(kicker, tx, y + 26 * u, L.text.w);
            spacing(ctx, 0);
        },
    });
    gap(28);
    // stamp
    blocks.push({
        h: 64 * u,
        draw: (y) => {
            const label = sold ? 'SOLD' : 'UNSOLD';
            ctx.font = `700 ${46 * u}px ${fonts.display}`;
            spacing(ctx, 8 * u);
            const tw = width(ctx, label) + 44 * u;
            const x0 = L.align === 'center' ? tx - tw / 2 : tx;
            rrect(ctx, x0, y, tw, 64 * u, 10 * u);
            if (sold) {
                ctx.fillStyle = team!.color;
                ctx.fill();
                ctx.lineWidth = 3 * u;
                ctx.strokeStyle = hexA(team!.accent, 0.9);
                ctx.stroke();
                ctx.fillStyle = team!.fg;
            } else {
                ctx.lineWidth = 3 * u;
                ctx.strokeStyle = MUTED;
                ctx.stroke();
                ctx.fillStyle = MUTED;
            }
            const save = ctx.textAlign;
            ctx.textAlign = 'center';
            // letter spacing adds trailing space: nudge right by half of it
            ctx.fillText(label, x0 + tw / 2 + 4 * u, y + 49 * u);
            ctx.textAlign = save;
            spacing(ctx, 0);
        },
    });
    gap(26);
    // name
    blocks.push({
        h: nameLH * fit.lines.length,
        draw: (y) => {
            ctx.font = `700 ${fit.size}px ${fonts.display}`;
            ctx.fillStyle = FG;
            fit.lines.forEach((line, i) => ctx.fillText(line, tx, y + nameLH * (i + 1) - fit.size * 0.1));
        },
    });
    if (meta) {
        gap(18);
        blocks.push({
            h: 34 * u,
            draw: (y) => {
                fitLine(ctx, meta, 500, 28 * u, fonts.body, 3 * u, L.text.w);
                ctx.fillStyle = MUTED;
                ctx.fillText(meta, tx, y + 28 * u, L.text.w);
                spacing(ctx, 0);
            },
        });
    }
    gap(44);
    // divider
    blocks.push({
        h: 4 * u,
        draw: (y) => {
            const w = 120 * u;
            ctx.fillStyle = sold ? accent : MUTED;
            ctx.fillRect(L.align === 'center' ? tx - w / 2 : tx, y, w, 4 * u);
        },
    });
    gap(34);
    // price label + price
    blocks.push({
        h: 30 * u,
        draw: (y) => {
            ctx.font = `600 ${26 * u}px ${fonts.body}`;
            spacing(ctx, 6 * u);
            ctx.fillStyle = MUTED;
            ctx.fillText(sold ? 'SOLD FOR' : 'BASE PRICE', tx, y + 26 * u);
            spacing(ctx, 0);
        },
    });
    gap(8);
    blocks.push({
        h: L.price * u * 0.86,
        draw: (y) => {
            ctx.font = `700 ${L.price * u}px ${fonts.display}`;
            let ps = L.price * u;
            while (ps > 40 && width(ctx, priceText) > L.text.w) {
                ps -= 6;
                ctx.font = `700 ${ps}px ${fonts.display}`;
            }
            ctx.fillStyle = sold ? GOLD : MUTED;
            ctx.fillText(priceText, tx, y + L.price * u * 0.8);
        },
    });
    gap(30);
    // team row
    blocks.push({
        h: 60 * u,
        draw: (y) => {
            if (!sold) {
                ctx.font = `500 ${32 * u}px ${fonts.body}`;
                ctx.fillStyle = MUTED;
                ctx.fillText('No team bid this time', tx, y + 42 * u);
                return;
            }
            ctx.font = `700 ${34 * u}px ${fonts.display}`;
            spacing(ctx, 2 * u);
            const chipW = width(ctx, team!.code) + 30 * u;
            ctx.font = `600 ${32 * u}px ${fonts.body}`;
            spacing(ctx, 0);
            const nameW = Math.min(width(ctx, team!.name), L.text.w - chipW - 20 * u);
            const total = chipW + 20 * u + nameW;
            const x0 = L.align === 'center' ? tx - total / 2 : tx;
            rrect(ctx, x0, y + 4 * u, chipW, 52 * u, 8 * u);
            ctx.fillStyle = team!.color;
            ctx.fill();
            const save = ctx.textAlign;
            ctx.textAlign = 'center';
            ctx.font = `700 ${34 * u}px ${fonts.display}`;
            spacing(ctx, 2 * u);
            ctx.fillStyle = team!.fg;
            ctx.fillText(team!.code, x0 + chipW / 2 + u, y + 42 * u);
            spacing(ctx, 0);
            ctx.textAlign = 'left';
            ctx.font = `600 ${32 * u}px ${fonts.body}`;
            ctx.fillStyle = FG;
            ctx.fillText(team!.name, x0 + chipW + 20 * u, y + 42 * u, nameW);
            ctx.textAlign = save;
        },
    });

    const total = blocks.reduce((s, b) => s + b.h, 0);
    let y = L.valign === 'middle' ? L.text.y + Math.max(0, (L.text.h - total) / 2) : L.text.y + Math.max(0, L.text.h - total);
    for (const b of blocks) {
        b.draw(y);
        y += b.h;
    }

    drawWatermark(ctx, W, L, logo, fonts);

    return new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the image'))), 'image/png')
    );
}

/** Bottom strip: Cricmawa logo + name + site, always present. */
function drawWatermark(ctx: Ctx, W: number, L: Layout, logo: HTMLImageElement | null, fonts: Fonts) {
    const u = L.u;
    const size = 64 * u;
    const host = location.host.replace(/^www\./, '');
    ctx.font = `700 ${40 * u}px ${fonts.display}`;
    spacing(ctx, 4 * u);
    const brandW = width(ctx, 'CRICMAWA');
    spacing(ctx, 0);
    ctx.font = `500 ${24 * u}px ${fonts.body}`;
    const hostW = width(ctx, host);
    const total = (logo ? size + 18 * u : 0) + brandW + 22 * u + hostW;
    const x0 = L.align === 'center' ? W / 2 - total / 2 : L.text.x;
    const cy = L.footerY;

    // hairline above the strip
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(L.align === 'center' ? W / 2 - total / 2 : L.text.x, cy - size / 2 - 22 * u, total, 1.5);

    let x = x0;
    if (logo) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x + size / 2, cy, size / 2, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(logo, x, cy - size / 2, size, size);
        ctx.restore();
        x += size + 18 * u;
    }
    ctx.textAlign = 'left';
    ctx.font = `700 ${40 * u}px ${fonts.display}`;
    spacing(ctx, 4 * u);
    ctx.fillStyle = FG;
    ctx.fillText('CRIC', x, cy + 14 * u);
    const cricW = width(ctx, 'CRIC');
    ctx.fillStyle = GOLD;
    ctx.fillText('MAWA', x + cricW, cy + 14 * u);
    spacing(ctx, 0);
    x += brandW + 22 * u;
    ctx.font = `500 ${24 * u}px ${fonts.body}`;
    ctx.fillStyle = MUTED;
    ctx.fillText(host, x, cy + 10 * u);
}

/** Relative luminance 0..1 of '#rrggbb'. */
function luminance(hex: string) {
    const n = parseInt(hex.replace('#', ''), 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
        const x = v / 255;
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** '#rrggbb' + alpha -> rgba() */
function hexA(hex: string, a: number) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export function cardFileName(d: CardData, ratio: CardRatio) {
    const slug = d.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'player';
    return `cricmawa-${slug}-${d.status}${d.team ? `-${d.team.toLowerCase()}` : ''}-${ratio.replace(':', 'x')}.png`;
}
