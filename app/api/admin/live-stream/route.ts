import { NextRequest, NextResponse } from 'next/server';
import { withAdmin } from '@/lib/adminAuth';
import { supabaseAdmin, hasServiceKey } from '@/lib/supabaseAdmin';
import { cleanStreamUrl, LIVE_STREAM_KEY } from '@/lib/liveStream';

export const dynamic = 'force-dynamic';

// POST { url: string | null }: admin sets or clears the live stream link.
export const POST = withAdmin(async (req: NextRequest) => {
    const body = await req.json().catch(() => ({}));
    const raw = body?.url;
    const clearing = raw == null || String(raw).trim() === '';
    const url = clearing ? null : cleanStreamUrl(raw);
    if (!clearing && !url) {
        return NextResponse.json({ error: 'Enter a valid http(s) link' }, { status: 400 });
    }
    if (!hasServiceKey) {
        return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set' }, { status: 500 });
    }
    const { error } = await supabaseAdmin
        .from('site_settings')
        .upsert({ key: LIVE_STREAM_KEY, value: url, updated_at: new Date().toISOString() });
    if (error) {
        const hint = error.code === '42P01' || /site_settings/.test(error.message) ? ' (run supabase/live-stream.sql)' : '';
        return NextResponse.json({ error: error.message + hint }, { status: 500 });
    }
    return NextResponse.json({ url });
});
