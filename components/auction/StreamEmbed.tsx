'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, MonitorPlay } from 'lucide-react';

/** The 11-char video id from any usual YouTube link (live/, watch?v=, youtu.be/, embed/, shorts/). */
export function youtubeId(url: string | null | undefined): string | null {
    if (!url) return null;
    const m = url.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:live\/|embed\/|shorts\/|watch\?(?:[^#]*&)?v=))([\w-]{11})(?![\w-])/);
    return m ? m[1] : null;
}

/**
 * The admin's stream link (live/meta/stream) as an inline YouTube player.
 * Not a YouTube link → renders nothing (the header "Watch the stream" button still opens it).
 * Collapsible so phones can get the space back; collapsing unmounts the player (stops audio/data).
 */
export default function StreamEmbed({ url }: { url: string | null | undefined }) {
    const id = youtubeId(url);
    const [open, setOpen] = useState(true);
    if (!id) return null;

    return (
        <section className="overflow-hidden rounded-xl border border-border bg-card">
            <button
                type="button"
                onClick={() => setOpen((o) => !o)}
                aria-expanded={open}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-sm font-semibold hover:bg-muted"
            >
                <span className="flex items-center gap-2">
                    <MonitorPlay className="h-4 w-4 text-destructive" />
                    Live stream
                </span>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    {open ? 'Hide' : 'Show'}
                    {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </span>
            </button>
            {open && (
                <div className="aspect-video w-full bg-black">
                    <iframe
                        key={id}
                        src={`https://www.youtube.com/embed/${id}?playsinline=1&rel=0`}
                        title="Cricmawa live stream"
                        className="h-full w-full border-0"
                        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                        allowFullScreen
                        referrerPolicy="strict-origin-when-cross-origin"
                    />
                </div>
            )}
        </section>
    );
}
