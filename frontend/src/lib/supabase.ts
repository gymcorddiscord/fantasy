import { createClient } from '@supabase/supabase-js';
import { watchedFetch } from './outage';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
    throw new Error(
        'VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set — copy frontend/.env.example to frontend/.env.local and fill them in.'
    );
}

// The test site tells the database so that QA test dates apply there only.
// The live site sends nothing and always runs on the real date.
const isTestSite = import.meta.env.VITE_SITE_ENV === 'test' || import.meta.env.DEV;

export const supabase = createClient(url, anonKey, {
    global: { fetch: watchedFetch, ...(isTestSite ? { headers: { 'x-gymcord-site': 'test' } } : {}) }
});
