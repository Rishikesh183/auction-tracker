import { createClient } from '@supabase/supabase-js';

// Server-side Supabase client for API routes.
// Uses the service role key when set (needed once the public write policies on
// the 2026 tables are removed - see supabase/lock-public-writes.sql).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// Don't throw at import: `next build` loads every route while collecting page data, so
// a missing env var would fail the whole deploy. Requests fail instead, with a clear log.
if (!supabaseUrl || !key) {
    console.error('[supabaseServer] NEXT_PUBLIC_SUPABASE_URL or a Supabase key is not set for this environment.');
}

export const supabaseServer = createClient(supabaseUrl || 'http://supabase-env-missing.invalid', key || 'missing', {
    auth: { persistSession: false, autoRefreshToken: false },
});
