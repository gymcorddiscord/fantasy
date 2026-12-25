import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const src = path.join(import.meta.dirname, '../../frontend/src');

it('every pop-up is one the Back button closes', () => {
    const wrong = fs
        .readdirSync(src, { recursive: true, encoding: 'utf8' })
        .filter((f) => f.endsWith('.tsx') && !['components/Dialog.tsx', 'components/PickPage.tsx'].includes(f.replaceAll('\\', '/')))
        .filter((f) => [...fs.readFileSync(path.join(src, f), 'utf8').matchAll(/import \{([^}]*)\} from 'gymcord-design-system'/g)].some((m) => /\b(Dialog|FeedbackButton)\b/.test(m[1])));
    expect(wrong, "import Dialog from components/Dialog, not from the design system").toEqual([]);
});
