/**
 * Runs inside every page a test opens, like toggles.ts, and reports any score that isn't under its own VT, UB, BB or FX.
 */
export const COLUMN_REPORT = 'A score is out of its column: ';

export function watchColumns(report: string) {
    const said = new Set<string>();
    let before = new Set<string>();
    const events = ['vault', 'bars', 'beam', 'floor'];
    setInterval(() => {
        const now = new Set<string>();
        for (const heads of document.querySelectorAll('.ev-heads')) {
            if (!heads.checkVisibility() || heads.children.length !== 4) continue;
            // The list the letters belong to is the nearest one with scores in it.
            let list = heads.parentElement;
            while (list && !list.querySelector('.tr-g__evs')) list = list.parentElement;
            for (const [i, event] of events.entries()) {
                const edge = heads.children[i].getBoundingClientRect().right;
                for (const score of list?.querySelectorAll(`.tr-g__ev--${event}`) ?? []) {
                    if (!score.checkVisibility() || score.querySelector('.tr-g__evk')?.checkVisibility()) continue; // a score with its own letters needs no column
                    const off = Math.round(score.getBoundingClientRect().right - edge);
                    if (Math.abs(off) > 4) now.add(`${location.hash.replace(/\d+/g, 'N')} at ${innerWidth}px, ${heads.children[i].textContent} in ${heads.parentElement!.className}: ${off}px off`);
                }
            }
        }
        // Seen twice in a row, so it isn't something still opening or moving.
        for (const found of now) if (before.has(found) && !said.has(found)) said.add(found), console.debug(report + found);
        before = now;
    }, 200);
}
