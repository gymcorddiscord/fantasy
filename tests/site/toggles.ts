/**
 * Runs inside every page a test opens, like scrollbar.ts, and reports any toggle whose options don't fill its bar:
 * an empty stretch at one end, options running past the edge, a bar too wide for its place, or words that are cut off.
 */
export const TOGGLE_REPORT = 'A toggle doesn’t fit: ';

export function watchToggles(report: string) {
    const said = new Set<string>();
    let before = new Set<string>();
    setInterval(() => {
        const now = new Set<string>();
        for (const bar of document.querySelectorAll('.gds-segmented')) {
            const options = [...bar.children];
            const box = bar.getBoundingClientRect();
            if (!options.length || !box.width || !bar.checkVisibility()) continue;
            const left = options[0].getBoundingClientRect().left - box.left;
            const right = box.right - options.at(-1)!.getBoundingClientRect().right;
            // Trend and List sit 4px out on purpose.
            let place = bar.parentElement!;
            while (!place.getBoundingClientRect().width && place.parentElement) place = place.parentElement; // some wrappers have no box of their own
            const over = box.right - place.getBoundingClientRect().right;
            // A side's name can be 30 letters, and ends in "..." on purpose.
            const cut = options.find((o) => o.scrollWidth > o.clientWidth + 1 && getComputedStyle(o).textOverflow !== 'ellipsis');
            const wrong = Math.abs(right - left) > 1.5 ? `${Math.round(left)}px free on the left, ${Math.round(right)}px on the right` : over > 5 ? `${Math.round(over)}px wider than its place` : cut ? `"${cut.textContent}" is cut off` : '';
            if (wrong) now.add(`${location.hash.replace(/\d+/g, 'N')} at ${innerWidth}px, ${options.map((o) => o.textContent).join(' | ')}: ${wrong}`);
        }
        // Seen twice in a row, so it isn't something still opening or moving.
        for (const found of now) if (before.has(found) && !said.has(found)) said.add(found), console.debug(report + found);
        before = now;
    }, 200);
}
