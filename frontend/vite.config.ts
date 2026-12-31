import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { homePageNews } from './src/lib/newsItems';
import { siteVersion } from './siteVersion';

// The shared design system's stylesheet pulls its font from Google Fonts. The
// app hosts the same font itself, so drop that import: one font load instead
// of two, and no visitor IPs sent to Google.
function stripGoogleFontImports(): Plugin {
    return {
        name: 'strip-google-font-imports',
        enforce: 'pre',
        transform(code, id) {
            if (!id.includes('gymcord-design-system') || !id.endsWith('.css')) return null;
            return code.replace(/@import\s*(?:url\(\s*)?(["'])https:\/\/fonts\.googleapis\.com.*?\1\s*\)?\s*;/g, '');
        }
    };
}

// Each design system icon ships its artwork in six weights and only two are
// ever drawn. Dropping the rest takes about a quarter off the app's download.
const UNUSED_ICON_WEIGHTS = new Set(['duotone', 'light', 'regular', 'thin']);

function dropUnusedIconWeights(): Plugin {
    return {
        name: 'drop-unused-icon-weights',
        apply: 'build',
        transform(code, id) {
            if (!id.includes('gymcord-design-system') || !id.endsWith('index.es.js')) return null;
            // Looks for `new Map([["bold", <svg>], ["thin", <svg>], ...])`.
            const cuts: [number, number][] = [];
            const visit = (node: any) => {
                if (!node || typeof node !== 'object') return;
                if (Array.isArray(node)) return node.forEach(visit);
                const entries = node.type === 'NewExpression' && node.callee.name === 'Map' ? node.arguments[0]?.elements : null;
                if (entries?.length === 6 && entries.every((e: any) => typeof e?.elements?.[0]?.value === 'string')) {
                    const drop = entries.filter((e: any) => UNUSED_ICON_WEIGHTS.has(e.elements[0].value));
                    if (drop.length === UNUSED_ICON_WEIGHTS.size) {
                        for (const e of drop) cuts.push([e.start, e.end]);
                        return;
                    }
                }
                for (const key in node) visit(node[key]);
            };
            visit(this.parse(code));
            if (cuts.length === 0) this.warn('No icon weights found to drop; the design system build may have changed.');
            let out = code;
            // Back to front, so earlier positions stay valid.
            for (const [start, end] of cuts.sort((a, b) => b[0] - a[0])) {
                const comma = out.slice(end).match(/^\s*,/)?.[0].length ?? 0;
                out = out.slice(0, start) + out.slice(end + comma);
            }
            return { code: out, map: null };
        }
    };
}

// Lets phones add the site to the home screen and open it full screen. The test
// site gets its own name and id, so both can be on one phone side by side.
function webManifest(): Plugin {
    const isTest = process.env.VITE_SITE_ENV === 'test';
    let base = '/';
    return {
        name: 'web-manifest',
        configResolved(config) {
            base = config.base;
        },
        transformIndexHtml(html) {
            return html.replaceAll('%APP_NAME%', isTest ? 'Gymcord TEST' : 'Gymcord');
        },
        generateBundle() {
            const icon = (size: number, purpose: string) => ({
                src: `${base}icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose
            });
            this.emitFile({
                type: 'asset',
                fileName: 'manifest.webmanifest',
                source: JSON.stringify({
                    id: base,
                    name: isTest ? 'Gymcord Fantasy TEST' : 'Gymcord Fantasy',
                    short_name: isTest ? 'Gymcord TEST' : 'Gymcord',
                    description: "Fantasy gymnastics for NCAA women's artistic gymnastics fans.",
                    start_url: base,
                    scope: base,
                    display: 'standalone',
                    background_color: '#0A0E14',
                    theme_color: '#131320',
                    icons: [icon(192, 'any'), icon(512, 'any'), icon(512, 'maskable')]
                }, null, 2)
            });
        }
    };
}

// What's new, for the box on the Gymcord home page (gymcorddiscord.github.io).
function homeNews(): Plugin {
    return {
        name: 'home-news',
        generateBundle() {
            this.emitFile({ type: 'asset', fileName: 'news.json', source: JSON.stringify(homePageNews()) });
        }
    };
}

// Deployed as a GitHub Pages *project* site (https://<org>.github.io/<repo>/),
// so every asset URL needs the repo name as a base path. Update this if the
// repo is ever renamed, or drop it to '/' if this moves to a custom domain
// or a user/org root page instead.
export default defineConfig({
    base: '/fantasy/',
    define: { __SITE_VERSION__: JSON.stringify(siteVersion()) },
    plugins: [stripGoogleFontImports(), dropUnusedIconWeights(), webManifest(), homeNews(), react()],
    server: {
        port: Number(process.env.PORT) || 5173
    },
    build: {
        outDir: 'dist',
        sourcemap: true,
        // One stylesheet for the whole app: pages share classes across files,
        // so loading styles page by page would change which rule wins.
        cssCodeSplit: false,
        rollupOptions: {
            output: {
                // Libraries change far less often than the app, so returning
                // visitors keep them cached across releases.
                manualChunks(id) {
                    if (id.endsWith('.css')) return; // keeps the stylesheet in import order
                    if (id.includes('node_modules/@supabase/')) return 'supabase';
                    if (/node_modules\/(react|react-dom|react-router|react-router-dom|@remix-run\/router|scheduler)\//.test(id)) return 'react';
                    if (id.includes('gymcord-design-system')) return 'design-system';
                }
            }
        }
    }
});
