'use client';

// Team squad share card (Squads tab -> "Squad card"), drawn on a <canvas> in the viewer's
// browser, same visual language as the sold/unsold card (lib/resultCard.ts): dark navy, one
// soft team glow, faded team code, slanted accent shapes, CRICMAWA footer.
// Zero server cost: no function, no Firebase reads beyond what the page already has.
//
// Layout: header, team name (1-3 lines, shrinks to fit) with an accent bar, one player photo
// top-right (captain, else the costliest player that has a photo, else none), four stat
// tiles, then the squad in 2-3 columns: "Bought at auction" (price in team accent) then
// "Retained". Row height adapts so a full 25-man squad always fits.

import { OVERSEAS_LIMIT, SQUAD_LIMIT, getTeam } from './teams';
import { formatLakhs, type Role } from './auction';
import { playerPhoto } from '@/components/PlayerAvatar';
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
    mix,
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

export interface SquadCardPlayer {
    name: string;
    /** lakhs */
    price: number;
    os?: boolean;
    captain?: boolean;
    /** bought at this auction (else retained / traded) */
    bought?: boolean;
    role?: Role | null;
}

export interface SquadCardData {
    team: string;
    /** in display order within each group */
    players: SquadCardPlayer[];
    /** committed purse left, lakhs (null = not seeded yet) */
    purse: number | null;
    /** photo keys to try, best first (captain, then costliest); first one that loads is used */
    photoKeys: string[];
}

interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}

interface SquadLayout {
    k: number;
    headerY: number;
    name: { x: number; top: number; w: number; h: number; size: number };
    photo: Box;
    ghost: { r: number; base: number; size: number };
    glow: { x: number; y: number; r: number };
    tiles: { x: number; y: number; w: number; cols: number; rowH: number; gap: number };
    list: { x: number; y: number; w: number; bottom: number; cols: number };
    footY: number;
}

const LAYOUTS: Record<CardRatio, SquadLayout> = {
    '16:9': {
        k: 1.25,
        headerY: 80,
        name: { x: 140, top: 130, w: 1040, h: 200, size: 150 },
        photo: { x: 1260, y: 60, w: 560, h: 470 },
        ghost: { r: 1900, base: 470, size: 470 },
        glow: { x: 1560, y: 220, r: 1000 },
        tiles: { x: 120, y: 368, w: 1100, cols: 4, rowH: 108, gap: 22 },
        list: { x: 120, y: 528, w: 1680, bottom: 975, cols: 3 },
        footY: 1035,
    },
    '1:1': {
        k: 1,
        headerY: 66,
        name: { x: 104, top: 108, w: 540, h: 160, size: 120 },
        photo: { x: 660, y: 58, w: 380, h: 262 },
        ghost: { r: 1060, base: 300, size: 300 },
        glow: { x: 900, y: 160, r: 700 },
        tiles: { x: 64, y: 300, w: 952, cols: 4, rowH: 88, gap: 16 },
        list: { x: 64, y: 418, w: 952, bottom: 985, cols: 2 },
        footY: 1040,
    },
    '9:16': {
        k: 1.15,
        headerY: 100,
        name: { x: 104, top: 190, w: 470, h: 420, size: 150 },
        photo: { x: 540, y: 140, w: 500, h: 560 },
        ghost: { r: 1060, base: 640, size: 420 },
        glow: { x: 820, y: 380, r: 900 },
        tiles: { x: 64, y: 730, w: 952, cols: 2, rowH: 112, gap: 20 },
        list: { x: 64, y: 1000, w: 952, bottom: 1800, cols: 2 },
        footY: 1862,
    },
};

const rendered = new Map<string, Promise<Blob>>();

export function renderSquadCard(d: SquadCardData, ratio: CardRatio): Promise<Blob> {
    const key = `${ratio}|${JSON.stringify(d)}`;
    let p = rendered.get(key);
    if (!p) {
        p = draw(d, ratio);
        rendered.set(key, p);
        p.catch(() => rendered.delete(key));
        while (rendered.size > 12) rendered.delete(rendered.keys().next().value!);
    }
    return p;
}

export function squadCardFileName(team: string, ratio: CardRatio) {
    return `cricmawa-${team.toLowerCase()}-squad-2027-${ratio.replace(':', 'x')}.png`;
}

async function firstPhoto(keys: string[]) {
    for (const key of keys.slice(0, 4)) {
        const src = playerPhoto(key);
        if (src.endsWith('default.svg')) continue;
        const img = await loadImage(src);
        if (img) return img;
    }
    return null;
}

async function draw(d: SquadCardData, ratio: CardRatio): Promise<Blob> {
    const [W, H] = CARD_SIZE[ratio];
    const L = LAYOUTS[ratio];
    const team = getTeam(d.team);
    const S = styleFor(team);
    const [f, img, logo] = await Promise.all([loadFonts(), firstPhoto(d.photoKeys), loadImage('/images/cricmawa_logo.png')]);

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(L.glow.x, L.glow.y, 0, L.glow.x, L.glow.y, L.glow.r);
    g.addColorStop(0, rgba(S.glow, 0.42));
    g.addColorStop(0.5, rgba(S.glow, 0.12));
    g.addColorStop(1, rgba(S.glow, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    dots(ctx, W, H, L.k);

    // faded team code behind the photo
    ctx.save();
    ctx.font = `400 ${L.ghost.size}px ${f.head}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = rgba(S.glow, img ? 0.14 : 0.2);
    ctx.fillText(d.team, L.ghost.r, L.ghost.base);
    ctx.lineWidth = 2.5 * L.k;
    ctx.strokeStyle = rgba(mix(S.glow, '#ffffff', 0.25), img ? 0.2 : 0.28);
    ctx.strokeText(d.team, L.ghost.r, L.ghost.base);
    ctx.restore();

    if (img) photo(ctx, img, L.photo, L.k);
    header(ctx, W, L.k, L.headerY, S, f, 'IPL 2027   ·   SQUAD');
    teamName(ctx, (team?.name ?? d.team).toUpperCase(), L, S, f);

    const bought = d.players.filter((p) => p.bought);
    const kept = d.players.filter((p) => !p.bought);
    const os = d.players.filter((p) => p.os).length;
    const spent = bought.reduce((s, p) => s + p.price, 0);
    tiles(
        ctx,
        [
            { k: 'PLAYERS', v: `${d.players.length}/${SQUAD_LIMIT}` },
            { k: 'OVERSEAS', v: `${os}/${OVERSEAS_LIMIT}` },
            { k: 'PURSE LEFT', v: d.purse == null ? '—' : formatLakhs(d.purse).toUpperCase() },
            { k: 'SPENT', v: spent ? formatLakhs(spent).toUpperCase() : '₹0', hot: true },
        ],
        L.tiles,
        L.k,
        S,
        f
    );

    list(ctx, bought, kept, L, S, f);
    footer(ctx, W, L.k, L.footY, S, f, logo);

    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the image'))), 'image/png'));
}

function photo(ctx: Ctx, img: HTMLImageElement, b: Box, k: number) {
    let s = b.h / img.naturalHeight;
    if (img.naturalWidth * s > b.w * 1.3) s = (b.w * 1.3) / img.naturalWidth;
    const w = img.naturalWidth * s;
    const h = img.naturalHeight * s;
    const cw = Math.max(b.w, w);
    const c = document.createElement('canvas');
    c.width = Math.round(cw);
    c.height = Math.round(b.h);
    const o = c.getContext('2d')!;
    o.drawImage(img, (cw - w) / 2, b.h - h, w, h);
    o.globalCompositeOperation = 'destination-in';
    const fade = o.createLinearGradient(0, b.h * 0.62, 0, b.h);
    fade.addColorStop(0, 'rgba(0,0,0,1)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    o.fillStyle = fade;
    o.fillRect(0, 0, cw, b.h);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 40 * k;
    ctx.drawImage(c, b.x + b.w / 2 - cw / 2, b.y);
    ctx.restore();
}

/** Team name in 1-3 lines, whichever gives the biggest type inside the box. */
function teamName(ctx: Ctx, name: string, L: SquadLayout, S: Style, f: Fonts) {
    const { x, top, w, h, size } = L.name;
    const words = name.split(/\s+/).filter(Boolean);
    const options: string[][] = [[words.join(' ')]];
    if (words.length >= 2) {
        let best: string[] = [];
        let bestDiff = Infinity;
        for (let i = 1; i < words.length; i++) {
            const a = words.slice(0, i).join(' ');
            const b = words.slice(i).join(' ');
            const diff = Math.abs(a.length - b.length);
            if (diff < bestDiff) [best, bestDiff] = [[a, b], diff];
        }
        options.push(best);
    }
    if (words.length >= 3) options.push(words.length === 3 ? words : [words[0], words.slice(1, -1).join(' '), words[words.length - 1]]);

    let pick = options[0];
    let pickSize = 0;
    for (const lines of options) {
        let s = Math.min(size, h / (lines.length * 0.95));
        ctx.font = `400 ${s}px ${f.head}`;
        while (s > 30 && Math.max(...lines.map((l) => tw(ctx, l))) > w) {
            s -= 2;
            ctx.font = `400 ${s}px ${f.head}`;
        }
        if (s > pickSize * 1.04) [pick, pickSize] = [lines, s];
    }

    ctx.font = `400 ${pickSize}px ${f.head}`;
    track(ctx, 0);
    ctx.textAlign = 'left';
    const lineH = pickSize * 0.95;
    const blockH = lineH * pick.length;
    const y0 = top + Math.max(0, (h - blockH) / 2);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 18 * L.k;
    ctx.fillStyle = WHITE;
    pick.forEach((l, i) => ctx.fillText(l, x, y0 + lineH * (i + 1) - pickSize * 0.08));
    ctx.restore();

    ctx.fillStyle = S.sec;
    const barH = blockH - pickSize * 0.1;
    para(ctx, x - 40 * L.k, y0 + pickSize * 0.06, 8 * L.k, barH, barH * 0.08);
    ctx.fill();
}

type Item = { head: string; meta: string } | { p: SquadCardPlayer } | null;

function list(ctx: Ctx, bought: SquadCardPlayer[], kept: SquadCardPlayer[], L: SquadLayout, S: Style, f: Fonts) {
    const k = L.k;
    const { x, y, w, bottom, cols } = L.list;
    const items: Item[] = [];
    if (bought.length) {
        items.push({ head: 'BOUGHT AT AUCTION', meta: String(bought.length) });
        bought.forEach((p) => items.push({ p }));
    }
    if (kept.length) {
        items.push({ head: 'RETAINED', meta: String(kept.length) });
        kept.forEach((p) => items.push({ p }));
    }
    if (!items.length) {
        ctx.font = `600 ${30 * k}px ${f.label}`;
        track(ctx, 30 * k * 0.2);
        ctx.fillStyle = MUTED;
        ctx.textAlign = 'center';
        ctx.fillText('SQUAD TO BE BUILT AT THE AUCTION', x + w / 2, y + (bottom - y) / 2);
        track(ctx, 0);
        ctx.textAlign = 'left';
        return;
    }

    // fill column by column; a heading never sits alone at the bottom of a column
    let rows = Math.ceil(items.length / cols);
    let grid: Item[][] = [];
    for (;;) {
        grid = [[]];
        for (const it of items) {
            let col = grid[grid.length - 1];
            if (col.length >= rows || (it && 'head' in it && col.length === rows - 1 && col.length > 0)) {
                col = [];
                grid.push(col);
            }
            col.push(it);
        }
        if (grid.length <= cols) break;
        rows++;
    }

    const gutter = 40 * k;
    const cw = (w - gutter * (cols - 1)) / cols;
    const rowH = Math.min(62 * k, (bottom - y) / rows);
    const fs = Math.min(rowH * 0.46, 30 * k);

    grid.forEach((col, ci) => {
        const cx = x + ci * (cw + gutter);
        col.forEach((it, ri) => {
            if (!it) return;
            const top = y + ri * rowH;
            const base = top + rowH * 0.66;
            if ('head' in it) {
                ctx.font = `700 ${fs * 0.82}px ${f.label}`;
                track(ctx, fs * 0.82 * 0.18);
                ctx.fillStyle = S.accent;
                ctx.textAlign = 'left';
                ctx.fillText(it.head, cx, base);
                const hw = tw(ctx, it.head);
                ctx.fillStyle = MUTED;
                ctx.fillText(it.meta, cx + hw + fs * 0.5, base);
                track(ctx, 0);
                ctx.fillStyle = rgba(S.accent, 0.5);
                ctx.fillRect(cx, top + rowH * 0.86, cw, 2 * k);
                return;
            }
            const p = it.p;
            // accent tick: bought = team accent, retained = muted
            ctx.fillStyle = p.bought ? S.accent : 'rgba(255,255,255,0.22)';
            para(ctx, cx, top + rowH * 0.22, 5 * k, rowH * 0.56, rowH * 0.06);
            ctx.fill();

            const price = formatLakhs(p.price).toUpperCase();
            ctx.font = `800 ${fs}px ${f.sans}`;
            const pw = tw(ctx, price);
            ctx.textAlign = 'right';
            ctx.fillStyle = p.bought ? S.accent : '#d5dae2';
            ctx.fillText(price, cx + cw, base);
            ctx.textAlign = 'left';

            // markers after the name: (C) captain, OS overseas
            const marks: { t: string; c: string }[] = [];
            if (p.captain) marks.push({ t: 'C', c: S.accent });
            if (p.os) marks.push({ t: 'OS', c: '#6fb3ff' });
            ctx.font = `700 ${fs * 0.62}px ${f.label}`;
            const markW = marks.reduce((s, m) => s + tw(ctx, m.t) + fs * 0.7, 0);

            const nx = cx + 22 * k;
            const maxName = cw - (nx - cx) - pw - markW - fs * 0.8;
            fit(ctx, p.name, 700, f.sans, fs, maxName, 0, fs * 0.6);
            let label = p.name;
            if (tw(ctx, label) > maxName) {
                while (label.length > 3 && tw(ctx, label + '…') > maxName) label = label.slice(0, -1);
                label += '…';
            }
            ctx.fillStyle = WHITE;
            ctx.fillText(label, nx, base);
            let mx = nx + tw(ctx, label) + fs * 0.45;
            ctx.font = `700 ${fs * 0.62}px ${f.label}`;
            for (const m of marks) {
                const mw = tw(ctx, m.t) + fs * 0.4;
                const mh = fs * 0.78;
                ctx.fillStyle = rgba(m.c, 0.18);
                para(ctx, mx, base - mh * 0.85, mw, mh, 0, 3 * k);
                ctx.fill();
                ctx.fillStyle = m.c;
                ctx.fillText(m.t, mx + fs * 0.2, base - mh * 0.85 + mh * 0.74);
                mx += mw + fs * 0.3;
            }

            ctx.fillStyle = 'rgba(255,255,255,0.06)';
            ctx.fillRect(cx, top + rowH - 1, cw, 1);
        });
    });
}
