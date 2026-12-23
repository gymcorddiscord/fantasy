/**
 * Phones and many Macs draw the scroll bar on top of the page, and tests don't show it. So this runs inside every
 * page a test opens, whatever the test is about, and reports anything too close to the right edge of what scrolls:
 * the page itself on phones, and pop-ups at every size. New pages and pop-ups are checked as soon as a test opens them.
 */
export const REPORT = 'Under the scroll bar: ';

export function watchScrollEdges(report: string) {
    const TEXT = 16; // words, icons, boxes and fields
    const FILL = 8; // a plain shaded row
    const measure = (root: Element, edge: number) => {
        let worst = '';
        let short = 0;
        for (const e of root.querySelectorAll<HTMLElement>('*')) {
            const box = e.getBoundingClientRect();
            if (box.width <= 2 || box.right <= edge - TEXT) continue;
            if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || e.closest('.sr-only')) continue;
            const c = getComputedStyle(e);
            const text = [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue?.trim());
            const drawn = /^(svg|img|input|select|textarea)$/i.test(e.tagName) || (parseFloat(c.borderRightWidth) > 0 && !/, 0\)$/.test(c.borderRightColor));
            const fill = e.matches('button, a, li') && !/, 0\)$/.test(c.backgroundColor);
            if (!text && !drawn && !fill) continue;
            let right = box.right;
            if (text && !drawn && !fill) {
                const range = document.createRange();
                range.selectNodeContents(e);
                right = Math.max(...[...range.getClientRects()].map((r) => r.right));
            }
            // What a box cuts off isn't on screen. A box that scrolls sideways moves its own contents.
            let sideways = false;
            for (let a = e.parentElement; a && a !== root; a = a.parentElement) {
                const x = getComputedStyle(a).overflowX;
                if (/auto|scroll/.test(x) && a.scrollWidth > a.clientWidth + 1) sideways = true;
                if (x !== 'visible') right = Math.min(right, a.getBoundingClientRect().right);
            }
            if (sideways) continue;
            const missing = (text || drawn ? TEXT : FILL) - (edge - right);
            if (missing > short + 0.5) {
                short = missing;
                worst = `${e.tagName.toLowerCase()}.${e.getAttribute('class') ?? ''} "${e.textContent?.trim().slice(0, 30)}" is ${Math.round(edge - right)}px from the edge`;
            }
        }
        return worst;
    };
    const look = () => {
        const dialog = [...document.querySelectorAll('[role="dialog"], dialog[open]')].filter((d) => d.checkVisibility()).at(-1);
        if (dialog) {
            const body = [dialog, ...dialog.querySelectorAll('*')].find((e) => /auto|scroll/.test(getComputedStyle(e).overflowY));
            if (!body) return ''; // nothing in it scrolls, like the tour's cards
            const found = measure(body, Math.min(body.getBoundingClientRect().right, innerWidth));
            return found && `${dialog.getAttribute('aria-label') ?? dialog.querySelector('h1, h2, h3')?.textContent ?? 'pop-up'}: ${found}`;
        }
        const main = document.querySelector('main');
        return main && innerWidth <= 600 ? measure(main, innerWidth) : '';
    };
    let before = '';
    const said = new Set<string>();
    const check = () => {
        const at = `${location.hash.replace(/\d+/g, 'N')} at ${innerWidth}px, `;
        const found = look();
        const now = found ? at + found : '';
        // Seen twice in a row, so it isn't something still opening or moving.
        if (now && now === before && !said.has(now)) {
            said.add(now);
            console.debug(report + now);
        }
        before = now;
    };
    setInterval(check, 200);
    // For the end of a test, so a pop-up opened at the last moment is still checked (fixtures.ts).
    Object.assign(window, { checkScrollEdges: async () => {
        check();
        await new Promise((r) => setTimeout(r, 250));
        check();
    } });
}
