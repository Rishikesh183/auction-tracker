'use client';

// "Auction in numbers" share card (home page -> Download stats card). Drawn on a <canvas> in the
// browser, same look as the sold card and squad card (lib/resultCard.ts, lib/squadCard.ts):
// dark navy, brand-gold glow, slanted tiles, CRICMAWA footer. Data: lib/auctionStats.ts.
//
// Layout: header, "AUCTION / IN NUMBERS" title with the top buy's photo, four tiles (sold,
// unsold, total spent, overseas), a "biggest jump" strip, then two panels: top 5 buys and
// spend by team (bars in each team's accent colour).

import { formatLakhs } from './auction';
import { formatX, type AuctionStats } from './auctionStats';
import { getTeam } from './teams';
import { photoKeyForName, playerPhoto } from '@/components/PlayerAvatar';
import {
    BG,
    CARD_SIZE,
    MUTED,
    WHITE,
    dots,
    fit,
    footer,
    header,
    loadFonts,
    loadImage,
    para,
    rgba,
    styleFor,
    tiles,
    track,
    tw,
    type CardRatio,
    type Ctx,
    type Fonts,
    type Style,
} from './resultCard';

const BRAND: Style = { glow: '#f2b33d', box: '#f2b33d', boxInk: '#0b0b0b', accent: '#f2b33d', accentInk: '#0b0b0b', sec: '#e0553f', secInk: WHITE };

interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}

interface StatsLayout {
    k: number;
    headerY: number;
    title: { x: number; top: number; w: number; h: number; size: number };
    photo: Box;
    /** room for the player's name under the photo (else the surname goes in the tag) */
    photoName: boolean;
    glow: { x: number; y: number; r: number };
    tiles: { x: number; y: number; w: number; cols: number; rowH: number; gap: number };
    jump: Box;
    buys: Box;
    teams: Box;
    footY: number;
}

const LAYOUTS: Record<CardRatio, StatsLayout> = {
    '16:9': {
        k: 1.25,
        headerY: 80,
        title: { x: 140, top: 125, w: 1000, h: 215, size: 130 },
        photo: { x: 1280, y: 40, w: 540, h: 440 },
        photoName: false,
        glow: { x: 1560, y: 220, r: 1000 },
        tiles: { x: 120, y: 368, w: 1180, cols: 4, rowH: 108, gap: 22 },
        jump: { x: 120, y: 500, w: 1680, h: 56 },
        buys: { x: 120, y: 585, w: 790, h: 390 },
        teams: { x: 990, y: 585, w: 810, h: 390 },
        footY: 1035,
    },
    '1:1': {
        k: 1,
        headerY: 66,
        title: { x: 104, top: 104, w: 560, h: 170, size: 110 },
        photo: { x: 660, y: 58, w: 380, h: 262 },
        photoName: false,
        glow: { x: 900, y: 160, r: 700 },
        tiles: { x: 64, y: 300, w: 952, cols: 4, rowH: 88, gap: 16 },
        jump: { x: 64, y: 410, w: 952, h: 46 },
        buys: { x: 64, y: 482, w: 450, h: 500 },
        teams: { x: 556, y: 482, w: 460, h: 500 },
        footY: 1040,
    },
    '9:16': {
        k: 1.15,
        headerY: 100,
        title: { x: 104, top: 190, w: 470, h: 420, size: 150 },
        photo: { x: 540, y: 140, w: 500, h: 560 },
        photoName: true,
        glow: { x: 820, y: 380, r: 900 },
        tiles: { x: 64, y: 730, w: 952, cols: 2, rowH: 112, gap: 20 },
        jump: { x: 64, y: 1004, w: 952, h: 60 },
        buys: { x: 64, y: 1100, w: 952, h: 310 },
        teams: { x: 64, y: 1440, w: 952, h: 370 },
        footY: 1862,
    },
};

const rendered = new Map<string, Promise<Blob>>();

export function renderStatsCard(s: AuctionStats, ratio: CardRatio): Promise<Blob> {
    let p = rendered.get(ratio);
    if (!p) {
        p = draw(s, ratio);
        rendered.set(ratio, p);
        p.catch(() => rendered.delete(ratio));
    }
    return p;
}

export const statsCardFileName = (ratio: CardRatio) => `cricmawa-ipl-2027-auction-stats-${ratio.replace(':', 'x')}.png`;

async function firstPhoto(names: string[]) {
    for (const n of names.slice(0, 4)) {
        const src = playerPhoto(photoKeyForName(n));
        if (src.endsWith('default.svg')) continue;
        const img = await loadImage(src);
        if (img) return img;
    }
    return null;
}

async function draw(s: AuctionStats, ratio: CardRatio): Promise<Blob> {
    const [W, H] = CARD_SIZE[ratio];
    const L = LAYOUTS[ratio];
    const S = BRAND;
    const [f, img, logo] = await Promise.all([loadFonts(), firstPhoto(s.topBuys.map((r) => r.name)), loadImage('/images/cricmawa_logo.png')]);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(L.glow.x, L.glow.y, 0, L.glow.x, L.glow.y, L.glow.r);
    g.addColorStop(0, rgba(S.glow, 0.34));
    g.addColorStop(0.5, rgba(S.glow, 0.1));
    g.addColorStop(1, rgba(S.glow, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    dots(ctx, W, H, L.k);

    const top = s.topBuys[0];
    if (img && top) {
        const surname = top.name.trim().split(/\s+/).pop()!.toUpperCase();
        const tag = L.photoName ? `TOP BUY  ${formatLakhs(top.price).toUpperCase()}` : `TOP BUY  ·  ${surname}  ·  ${formatLakhs(top.price).toUpperCase()}`;
        photo(ctx, img, L.photo, L.k, tag, L.photoName ? top.name.toUpperCase() : null, S, f);
    }
    header(ctx, W, L.k, L.headerY, S, f, 'IPL 2027   ·   AUCTION');
    title(ctx, L, S, f);

    tiles(
        ctx,
        [
            { k: 'SOLD', v: String(s.sold) },
            { k: 'UNSOLD', v: String(s.unsold) },
            { k: 'TOTAL SPENT', v: formatLakhs(s.spent).toUpperCase(), hot: true },
            { k: 'OVERSEAS', v: String(s.overseasSold) },
        ],
        L.tiles,
        L.k,
        S,
        f
    );

    jumpStrip(ctx, s, L, S, f);
    buysPanel(ctx, s, L, S, f);
    teamsPanel(ctx, s, L, S, f);
    footer(ctx, W, L.k, L.footY, S, f, logo);

    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the image'))), 'image/png'));
}

function photo(ctx: Ctx, img: HTMLImageElement, b: Box, k: number, tag: string, name: string | null, S: Style, f: Fonts) {
    let sc = b.h / img.naturalHeight;
    if (img.naturalWidth * sc > b.w * 1.3) sc = (b.w * 1.3) / img.naturalWidth;
    const w = img.naturalWidth * sc;
    const h = img.naturalHeight * sc;
    const cw = Math.max(b.w, w);
    const c = document.createElement('canvas');
    c.width = Math.round(cw);
    c.height = Math.round(b.h);
    const o = c.getContext('2d')!;
    o.drawImage(img, (cw - w) / 2, b.h - h, w, h);
    o.globalCompositeOperation = 'destination-in';
    const fade = o.createLinearGradient(0, b.h * 0.6, 0, b.h);
    fade.addColorStop(0, 'rgba(0,0,0,1)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    o.fillStyle = fade;
    o.fillRect(0, 0, cw, b.h);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 40 * k;
    ctx.drawImage(c, b.x + b.w / 2 - cw / 2, b.y);
    ctx.restore();

    // caption under the photo: TOP BUY ₹28 CR / NAME
    const cx = b.x + b.w / 2;
    ctx.textAlign = 'center';
    const ts = fit(ctx, tag, 700, f.label, 22 * k, b.w * 0.9, 0.18);
    const tagW = tw(ctx, tag) + ts;
    ctx.fillStyle = S.accent;
    para(ctx, cx - tagW / 2, b.y + b.h - ts * 2.6, tagW, ts * 1.5, ts * 0.25, 3 * k);
    ctx.fill();
    ctx.fillStyle = S.accentInk;
    ctx.fillText(tag, cx + ts * 0.1, b.y + b.h - ts * 1.5);
    if (name) {
        fit(ctx, name, 800, f.sans, 26 * k, b.w * 0.95, 0.04);
        ctx.fillStyle = WHITE;
        ctx.fillText(name, cx, b.y + b.h + ts * 0.3);
    }
    track(ctx, 0);
    ctx.textAlign = 'left';
}

function title(ctx: Ctx, L: StatsLayout, S: Style, f: Fonts) {
    const { x, top, w, h, size } = L.title;
    const lines = ['AUCTION', 'IN NUMBERS'];
    let s = Math.min(size, h / (lines.length * 0.95));
    ctx.font = `400 ${s}px ${f.head}`;
    while (s > 30 && Math.max(...lines.map((l) => tw(ctx, l))) > w) {
        s -= 2;
        ctx.font = `400 ${s}px ${f.head}`;
    }
    track(ctx, 0);
    ctx.textAlign = 'left';
    const lineH = s * 0.95;
    const blockH = lineH * lines.length;
    const y0 = top + Math.max(0, (h - blockH) / 2);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 18 * L.k;
    lines.forEach((l, i) => {
        ctx.fillStyle = i ? S.accent : WHITE;
        ctx.fillText(l, x, y0 + lineH * (i + 1) - s * 0.08);
    });
    ctx.restore();
    ctx.fillStyle = S.sec;
    const barH = blockH - s * 0.1;
    para(ctx, x - 40 * L.k, y0 + s * 0.06, 8 * L.k, barH, barH * 0.08);
    ctx.fill();
}

function jumpStrip(ctx: Ctx, s: AuctionStats, L: StatsLayout, S: Style, f: Fonts) {
    const j = s.jumps[0];
    if (!j) return;
    const { x, y, w, h } = L.jump;
    const k = L.k;
    ctx.fillStyle = 'rgba(18,24,36,0.88)';
    para(ctx, x, y, w - h * 0.2, h, h * 0.2, 8 * k);
    ctx.fill();
    ctx.lineWidth = 1.5 * k;
    ctx.strokeStyle = rgba(S.accent, 0.35);
    ctx.stroke();

    const base = y + h * 0.66;
    const fs = h * 0.42;
    let cx = x + h * 0.2 + 26 * k;
    ctx.textAlign = 'left';
    ctx.font = `700 ${fs * 0.8}px ${f.label}`;
    track(ctx, fs * 0.8 * 0.18);
    ctx.fillStyle = S.accent;
    ctx.fillText('BIGGEST JUMP', cx, base);
    cx += tw(ctx, 'BIGGEST JUMP') + fs * 0.9;
    track(ctx, 0);

    const xs = formatX(j.x);
    ctx.font = `800 ${fs * 1.25}px ${f.sans}`;
    const xw = tw(ctx, xs);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#3ddc84';
    ctx.fillText(xs, x + w - h * 0.2 - 24 * k, base + fs * 0.1);
    ctx.textAlign = 'left';

    const prices = `${formatLakhs(j.base)} → ${formatLakhs(j.price)}`.toUpperCase();
    ctx.font = `700 ${fs}px ${f.sans}`;
    const pw = tw(ctx, prices);
    const nameMax = x + w - h * 0.2 - 24 * k - xw - fs * 1.2 - pw - fs * 1.2 - cx;
    const name = `${j.name.toUpperCase()}${j.team ? ` (${j.team})` : ''}`;
    fit(ctx, name, 800, f.sans, fs, nameMax, 0, fs * 0.55);
    ctx.fillStyle = WHITE;
    ctx.fillText(name, cx, base);
    const nw = Math.min(tw(ctx, name), nameMax);
    ctx.font = `700 ${fs}px ${f.sans}`;
    ctx.fillStyle = '#d5dae2';
    ctx.fillText(prices, cx + nw + fs * 1.0, base);
}

function panelHead(ctx: Ctx, text: string, b: Box, k: number, S: Style, f: Fonts, fs: number) {
    ctx.font = `700 ${fs}px ${f.label}`;
    track(ctx, fs * 0.18);
    ctx.fillStyle = S.accent;
    ctx.textAlign = 'left';
    ctx.fillText(text, b.x, b.y + fs);
    track(ctx, 0);
    ctx.fillStyle = rgba(S.accent, 0.5);
    ctx.fillRect(b.x, b.y + fs * 1.5, b.w, 2 * k);
    return b.y + fs * 1.5 + 6 * k;
}

function chip(ctx: Ctx, code: string, x: number, base: number, fs: number, k: number, f: Fonts) {
    const t = getTeam(code);
    ctx.font = `700 ${fs * 0.7}px ${f.label}`;
    track(ctx, fs * 0.05);
    const w = fs * 2.7;
    const h = fs * 1.0;
    ctx.fillStyle = t?.color ?? '#444';
    para(ctx, x, base - h * 0.82, w, h, h * 0.15, 3 * k);
    ctx.fill();
    ctx.fillStyle = t?.fg ?? WHITE;
    ctx.textAlign = 'center';
    ctx.fillText(code, x + w / 2 + h * 0.07, base - h * 0.82 + h * 0.74);
    ctx.textAlign = 'left';
    track(ctx, 0);
    return w;
}

function buysPanel(ctx: Ctx, s: AuctionStats, L: StatsLayout, S: Style, f: Fonts) {
    const k = L.k;
    const b = L.buys;
    const hs = 24 * k;
    const y = panelHead(ctx, 'TOP BUYS', b, k, S, f, hs);
    const rows = s.topBuys.length || 1;
    const rowH = Math.min(70 * k, (b.y + b.h - y) / rows);
    const fs = Math.min(rowH * 0.42, 30 * k);
    // one name size for every row: the size the longest name needs (not below 70%), rest truncates
    ctx.font = `800 ${fs}px ${f.sans}`;
    const nameRoom = (r: (typeof s.topBuys)[number]) => b.x + b.w - tw(ctx, formatLakhs(r.price).toUpperCase()) - fs * 0.7 - fs * 2.7 - fs * 0.5 - (b.x + fs * 1.4);
    const rooms = s.topBuys.map(nameRoom);
    const nameFs = Math.min(...s.topBuys.map((r, i) => fit(ctx, r.name, 700, f.sans, fs, rooms[i], 0, fs * 0.7)), fs);
    s.topBuys.forEach((r, i) => {
        const top = y + i * rowH;
        const base = top + rowH * 0.64;
        ctx.textAlign = 'left';
        ctx.font = `400 ${fs * 1.3}px ${f.head}`;
        ctx.fillStyle = i ? MUTED : S.accent;
        ctx.fillText(String(i + 1), b.x, base + fs * 0.1);
        const nx = b.x + fs * 1.4;

        const price = formatLakhs(r.price).toUpperCase();
        ctx.font = `800 ${fs}px ${f.sans}`;
        const pw = tw(ctx, price);
        ctx.textAlign = 'right';
        ctx.fillStyle = S.accent;
        ctx.fillText(price, b.x + b.w, base);
        ctx.textAlign = 'left';

        const chipX = b.x + b.w - pw - fs * 0.7 - fs * 2.7;
        chip(ctx, r.team ?? '', chipX, base, fs, k, f);

        const maxName = chipX - nx - fs * 0.5;
        ctx.font = `700 ${nameFs}px ${f.sans}`;
        let label = r.name;
        if (tw(ctx, label) > maxName) {
            while (label.length > 3 && tw(ctx, label + '…') > maxName) label = label.slice(0, -1);
            label += '…';
        }
        ctx.fillStyle = WHITE;
        ctx.fillText(label, nx, base);

        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(b.x, top + rowH - 1, b.w, 1);
    });
}

function teamsPanel(ctx: Ctx, s: AuctionStats, L: StatsLayout, S: Style, f: Fonts) {
    const k = L.k;
    const b = L.teams;
    const hs = 24 * k;
    const y = panelHead(ctx, 'SPEND BY TEAM', b, k, S, f, hs);
    const rowH = (b.y + b.h - y) / s.teams.length;
    const fs = Math.min(rowH * 0.56, 26 * k);
    const max = s.teams[0]?.spent || 1;
    ctx.font = `800 ${fs}px ${f.sans}`;
    const amtW = Math.max(...s.teams.map((t) => tw(ctx, formatLakhs(t.spent).toUpperCase())));
    s.teams.forEach((t, i) => {
        const top = y + i * rowH;
        const base = top + rowH * 0.7;
        const cw = chip(ctx, t.code, b.x, base, fs, k, f);
        const bx = b.x + cw + fs * 0.7;
        const bw = b.w - (bx - b.x) - amtW - fs * 0.8;
        const bh = Math.max(6 * k, rowH * 0.32);
        const by = base - fs * 0.72 + (fs * 0.72 - bh) / 2 + fs * 0.05;
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        para(ctx, bx, by, bw, bh, 0, bh / 2);
        ctx.fill();
        ctx.fillStyle = styleFor(getTeam(t.code)).accent;
        para(ctx, bx, by, Math.max(bh, (t.spent / max) * bw), bh, 0, bh / 2);
        ctx.fill();
        ctx.font = `800 ${fs}px ${f.sans}`;
        ctx.textAlign = 'right';
        ctx.fillStyle = WHITE;
        ctx.fillText(formatLakhs(t.spent).toUpperCase(), b.x + b.w, base);
        ctx.textAlign = 'left';
    });
}
