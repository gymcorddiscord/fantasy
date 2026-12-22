/// <reference types="vite/client" />

interface ImportMetaEnv {
    readonly VITE_SUPABASE_URL: string;
    readonly VITE_SUPABASE_ANON_KEY: string;
    /** 'test' on the beta test site; unset on the stable site. */
    readonly VITE_SITE_ENV?: string;
}
