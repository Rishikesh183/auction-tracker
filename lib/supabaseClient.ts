import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// Don't throw at import: that fails `next build` (and every page that imports this)
// when the env is missing. Queries fail instead, and this logs why.
if (!supabaseUrl || !supabaseAnonKey) {
    console.error('[supabaseClient] NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY are not set for this environment.');
}

// Client-side Supabase client for browser usage
export const supabase = createClient(supabaseUrl || 'http://supabase-env-missing.invalid', supabaseAnonKey || 'missing', {
    realtime: {
        params: {
            eventsPerSecond: 10,
        },
    },
});
