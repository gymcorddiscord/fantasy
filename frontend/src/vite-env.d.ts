/// <reference types="vite/client" />

/** The newest version in lib/changelog.ts. See vite.config.ts. */
declare const __SITE_VERSION__: string;

interface ImportMetaEnv {
    readonly VITE_SUPABASE_URL: string;
    readonly VITE_SUPABASE_ANON_KEY: string;
    /** 'test' on the beta test site; unset on the stable site. */
    readonly VITE_SITE_ENV?: string;
}
