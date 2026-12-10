import { NextResponse } from 'next/server';
import { supabaseAdmin, hasServiceKey } from '@/lib/supabaseAdmin';
import { LIVE_STREAM_KEY, cleanStreamUrl } from '@/lib/liveStream';

// GET only. The admin POST lives at /api/admin/live-stream, so this public route
// can stay outside the Clerk middleware (middleware runs on every request, even CDN hits).

export const dynamic = 'force-dynamic';

// GET: public. Every viewer's header polls this, so the CDN absorbs the traffic.
// Last value read, kept if Supabase errors so the button doesn't vanish mid-stream.
let lastUrl: string | null = null;

export async function GET() {
    let url: string | null = lastUrl;
    if (hasServiceKey) {
        try {
            const { data, error } = await supabaseAdmin.from('site_settings').select('value').eq('key', LIVE_STREAM_KEY).maybeSingle();
            if (!error) url = lastUrl = cleanStreamUrl(data?.value);
        } catch {
            /* keep lastUrl */
        }
    }
    return NextResponse.json(
        { url },
        {
            headers: {
                // Browser: always ask again. CDN: share one answer for 30 s across all viewers.
                'Cache-Control': 'public, max-age=0, must-revalidate',
                'CDN-Cache-Control': 'max-age=30, stale-while-revalidate=60',
            },
        }
    );
}
