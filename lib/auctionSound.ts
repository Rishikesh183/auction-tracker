'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { LiveResult } from './auction';

// Sold / unsold sounds for viewers.
//  - public/sounds/sold.mp3:   hammer + crowd cheer (44 KB)
//  - public/sounds/unsold.mp3: hammer + losing piano (30 KB)
//  Mixkit "Hammer hit on wood", "Huge crowd cheering victory", "Losing piano"
//  (Mixkit Sound Effects Free License: free, no attribution). Same files as the mock auction.
// The files download only after the viewer's first tap/click/key press, and only if sound
// is on, so muted viewers never fetch them. If they fail to load, a synthesised gavel +
// chime (Web Audio, below) plays instead.
//
// Browsers only allow audio after the user has interacted with the page, so the
// AudioContext is created/resumed on the first tap, click or key press. Until then
// results arrive silently (nothing queues up to blast out later).

const KEY = 'cricmawa-sound';
const VOLUME = 0.5;
/** Level for the mp3 files (they're mastered quieter than the synth). */
const FILE_VOLUME = 0.85;

type Kind = 'sold' | 'unsold';
const buffers: Partial<Record<Kind, AudioBuffer>> = {};
let filesP: Promise<void> | null = null;
let playing: AudioBufferSourceNode | null = null;

/** Fetch + decode both files once (after unlock, sound on). Failure: retry next time, synth meanwhile. */
function loadFiles(c: AudioContext) {
    filesP ??= Promise.all(
        (['sold', 'unsold'] as const).map(async (k) => {
            const r = await fetch(`/sounds/${k}.mp3`);
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            buffers[k] = await c.decodeAudioData(await r.arrayBuffer());
        })
    )
        .then(() => undefined)
        .catch(() => {
            filesP = null;
        });
    return filesP;
}

/** Play a decoded file (or its first `dur` s); a new result cuts off the previous sound. Returns false if not loaded. */
function playFile(c: AudioContext, k: Kind, dur?: number) {
    const buf = buffers[k];
    if (!buf) return false;
    try {
        playing?.stop();
    } catch {
        /* already ended */
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    const g = c.createGain();
    g.gain.value = FILE_VOLUME;
    if (dur) {
        // short clip (preview): fade out instead of a hard cut
        g.gain.setValueAtTime(FILE_VOLUME, c.currentTime + dur - 0.15);
        g.gain.linearRampToValueAtTime(0, c.currentTime + dur);
    }
    src.connect(g).connect(c.destination);
    src.onended = () => {
        if (playing === src) playing = null;
    };
    if (dur) src.start(0, 0, dur);
    else src.start();
    playing = src;
    return true;
}

let ac: AudioContext | null = null;
let unlockBound = false;

function audio(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!ac) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return null;
        ac = new AC();
    }
    return ac;
}

/** Create/resume the AudioContext on the first user gesture. */
function bindUnlock() {
    if (unlockBound || typeof window === 'undefined') return;
    unlockBound = true;
    const unlock = () => {
        const c = audio();
        if (c && c.state !== 'running') void c.resume();
        if (c && read()) void loadFiles(c);
        if (c?.state === 'running') {
            window.removeEventListener('pointerdown', unlock);
            window.removeEventListener('keydown', unlock);
        }
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
}

function ready(): AudioContext | null {
    const c = audio();
    return c && c.state === 'running' ? c : null;
}

/** Wooden gavel knock: filtered noise click + a short low thump. */
function knock(c: AudioContext, out: AudioNode, t: number, level = 1) {
    const len = Math.floor(c.sampleRate * 0.06);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    const noise = c.createBufferSource();
    noise.buffer = buf;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100;
    bp.Q.value = 0.9;
    const ng = c.createGain();
    ng.gain.value = 0.9 * level;
    noise.connect(bp).connect(ng).connect(out);
    noise.start(t);

    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(190, t);
    o.frequency.exponentialRampToValueAtTime(70, t + 0.14);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9 * level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.2);
}

/** Bell-ish tone: fundamental + inharmonic partial, exponential decay. */
function bell(c: AudioContext, out: AudioNode, t: number, f: number, dur: number, level = 1, type: OscillatorType = 'sine') {
    for (const [mult, amp] of [
        [1, 1],
        [2.76, 0.22],
        [5.4, 0.06],
    ] as const) {
        const o = c.createOscillator();
        o.type = type;
        o.frequency.value = f * mult;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.32 * amp * level, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur / mult ** 0.3);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + dur + 0.05);
    }
}

function master(c: AudioContext) {
    const g = c.createGain();
    g.gain.value = VOLUME;
    // gentle limiter so two sounds overlapping never clip
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 6;
    g.connect(comp).connect(c.destination);
    return g;
}

/**
 * Play the file; if it is still downloading (a result right after the first tap),
 * wait up to 2 s for it before falling back to the synthesised sound.
 */
async function playKind(k: Kind, synth: (c: AudioContext) => void) {
    const c = ready();
    if (!c) return;
    if (!buffers[k]) {
        const p = loadFiles(c);
        await Promise.race([p, new Promise((r) => setTimeout(r, 2000))]);
    }
    if (!playFile(c, k)) synth(c);
}

export function playSold() {
    void playKind('sold', synthSold);
}

export function playUnsold() {
    void playKind('unsold', synthUnsold);
}

function synthSold(c: AudioContext) {
    const out = master(c);
    const t = c.currentTime + 0.02;
    knock(c, out, t);
    knock(c, out, t + 0.17, 0.85);
    bell(c, out, t + 0.42, 784, 1.1); // G5
    bell(c, out, t + 0.58, 1175, 1.6); // D6
}

function synthUnsold(c: AudioContext) {
    const out = master(c);
    const t = c.currentTime + 0.02;
    knock(c, out, t, 0.6);
    bell(c, out, t + 0.28, 392, 0.7, 0.55, 'triangle'); // G4
    bell(c, out, t + 0.5, 311, 1.0, 0.55, 'triangle'); // Eb4
}

// ---- preference (on by default, remembered per browser) ----------------------------

const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
};
const read = () => {
    try {
        return localStorage.getItem(KEY) !== '0';
    } catch {
        return true;
    }
};

export function useSoundPref(): [boolean, (on: boolean) => void] {
    const on = useSyncExternalStore(subscribe, read, () => false);
    const set = (v: boolean) => {
        try {
            localStorage.setItem(KEY, v ? '1' : '0');
        } catch {
            /* private mode: still toggles for this page view via listeners below */
        }
        // the click itself is a user gesture: unlock now and play a preview when turning on
        const c = audio();
        if (v && c) {
            void loadFiles(c);
            void c.resume().then(() => playPreview());
        }
        listeners.forEach((l) => l());
    };
    return [on, set];
}

/** Turning sound on: the hammer from the start of sold.mp3 (synth knock if not loaded yet). */
async function playPreview() {
    const c = ready();
    if (!c) return;
    if (!buffers.sold) await Promise.race([loadFiles(c), new Promise((r) => setTimeout(r, 1500))]);
    if (!playFile(c, 'sold', 0.8)) knock(c, master(c), c.currentTime + 0.02, 0.7);
}

/**
 * Play a sound when a player is newly sold or goes unsold.
 * Ignores everything present on first load and anything older than 30 s
 * (reconnects, late joiners), and plays only the newest if several land at once.
 */
export function useResultSounds(results: Record<string, LiveResult>, loaded: boolean, on: boolean) {
    const seen = useRef<Map<string, string> | null>(null);

    useEffect(() => {
        bindUnlock();
    }, []);

    useEffect(() => {
        if (!loaded) return;
        const now = new Map(Object.entries(results).map(([k, r]) => [k, `${r.status}|${r.team ?? ''}|${r.price ?? ''}`]));
        const prev = seen.current;
        seen.current = now;
        if (!prev || !on) return;
        let newest: LiveResult | null = null;
        for (const [k, sig] of now) {
            if (prev.get(k) === sig) continue;
            const r = results[k];
            if (typeof r.at === 'number' && Math.abs(Date.now() - r.at) > 30_000) continue;
            if (!newest || (r.at ?? 0) > (newest.at ?? 0)) newest = r;
        }
        if (newest) (newest.status === 'sold' ? playSold : playUnsold)();
    }, [results, loaded, on]);
}
