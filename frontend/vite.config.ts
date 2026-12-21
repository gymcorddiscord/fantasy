import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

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

// Deployed as a GitHub Pages *project* site (https://<org>.github.io/<repo>/),
// so every asset URL needs the repo name as a base path. Update this if the
// repo is ever renamed, or drop it to '/' if this moves to a custom domain
// or a user/org root page instead.
export default defineConfig({
    base: '/gymcord-fantasy-web-app/',
    plugins: [stripGoogleFontImports(), react()],
    server: {
        port: Number(process.env.PORT) || 5173
    },
    build: {
        outDir: 'dist',
        sourcemap: true
    }
});
