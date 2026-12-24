import { downloadFile } from './spreadsheet';
import type { NcaaTeam } from './api';

export interface DraftImage {
    /** Small line above the names, for example "Practice draft". */
    kicker?: string;
    leagueName: string;
    teamName: string;
    colors: [string | null, string | null];
    /** What the total is, if not scoring potential. */
    totalName?: string;
    /** Left out for a team without scores. */
    total?: { score: string; rank?: number; /** After the medal, such as "of 8 this week". */ note?: string };
    /** What the scores are: "by NQS". */
    scoreName?: string;
    highlights: { label: string; name: string; detail: string; team?: NcaaTeam; stripe?: string; rank?: number }[];
    events: { name: string; score?: string; rank?: number; gymnasts: { name: string; detail: string; stripe: string }[]; /** The details are words, not scores. */ words?: boolean }[];
    /** Everyone with her school's logo. The events are then only their totals, on one line. */
    roster?: { name: string; team: NcaaTeam }[];
    /** Small line under the total. */
    note?: string;
}

// Always the dark look, whatever the page is set to, so every shared image matches.
const INK = { page: '#0a0a13', box: '#1c1c2e', pill: '#27273d', text: '#f5f5fa', soft: '#a3a3bf' };
const MEDALS: Record<number, [string, string, string]> = { 1: ['#ffe08a', '#f5b400', '#3a2a00'], 2: ['#eef1f6', '#aeb6c4', '#20242c'], 3: ['#f0b98a', '#b8703a', '#2e1600'] };
const WORDS = '"M PLUS 1p", sans-serif';
const NUMBERS = '"Space Mono", monospace';
const W = 1080;
const PAD = 56;
/** Most names on one line of an event. */
const PER_LINE = 5;

export const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

const loadImage = (src: string) =>
    new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });

const loadLogo = (team: NcaaTeam) => (team.logoUrl ? loadImage(`${import.meta.env.BASE_URL}${team.logoUrl}`) : Promise.resolve(null));

/** "beam-team-draft.png" */
export const imageName = (teamName: string, what: string) => `${teamName.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'my-team'}-${what}.png`;

/** Draws a team as a PNG in the browser. */
export async function drawDraftImage(d: DraftImage): Promise<Blob> {
    const [logos, rosterLogos, mark] = await Promise.all([
        Promise.all(d.highlights.map((h) => (h.team ? loadLogo(h.team) : null))),
        Promise.all((d.roster ?? []).map((g) => loadLogo(g.team))),
        loadImage(`${import.meta.env.BASE_URL}icon-192.png`),
        ...[`400 24px ${WORDS}`, `700 24px ${WORDS}`, `800 24px ${WORDS}`, `400 24px ${NUMBERS}`, `700 24px ${NUMBERS}`].map((f) => document.fonts.load(f).catch(() => []))
    ]);

    const lines = (n: number) => Math.max(1, Math.ceil(n / PER_LINE));
    const top = d.kicker ? 250 : 210;
    const tileRows = Math.ceil(d.highlights.length / 2);
    const eventHeights = d.events.map((e) => lines(e.gymnasts.length) * 92 + 14);
    const potentialTop = top + tileRows * 172 + (tileRows ? 24 : 0);
    const rosterRow = 84;
    const totalsHeight = d.events.length > 0 ? 130 : 0;
    const bodyHeight = d.roster ? totalsHeight + Math.ceil(d.roster.length / 2) * rosterRow : eventHeights.reduce((a, b) => a + b, 0);
    const eventsTop = potentialTop + (d.total ? (d.note ? 118 : 90) : 0);
    const H = eventsTop + bodyHeight + 100;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext('2d')!;
    c.textBaseline = 'middle';
    c.fillStyle = INK.page;
    c.fillRect(0, 0, W, H);

    /** Text that gets smaller, then loses its end, to fit. Returns its width. */
    const text = (s: string, x: number, y: number, o: { size: number; weight?: number; family?: string; color?: string; max?: number; min?: number; align?: CanvasTextAlign }) => {
        let size = o.size;
        const max = o.max ?? W;
        const set = () => (c.font = `${o.weight ?? 400} ${size}px ${o.family ?? WORDS}`);
        set();
        while (c.measureText(s).width > max && size > (o.min ?? o.size)) {
            size -= 1;
            set();
        }
        let shown = s;
        while (c.measureText(shown).width > max && shown.length > 1) shown = `${shown.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
        c.fillStyle = o.color ?? INK.text;
        c.textAlign = o.align ?? 'left';
        c.fillText(shown, x, y);
        return c.measureText(shown).width;
    };
    const box = (x: number, y: number, w: number, h: number, r: number, draw: () => void) => {
        c.save();
        c.beginPath();
        c.moveTo(x + r, y);
        c.arcTo(x + w, y, x + w, y + h, r);
        c.arcTo(x + w, y + h, x, y + h, r);
        c.arcTo(x, y + h, x, y, r);
        c.arcTo(x, y, x + w, y, r);
        c.closePath();
        c.clip();
        draw();
        c.restore();
    };
    const fill = (color: string | CanvasGradient, x: number, y: number, w: number, h: number) => {
        c.fillStyle = color;
        c.fillRect(x, y, w, h);
    };
    const PILL = { w: 74, h: 44 };
    const medal = (rank: number, x: number, y: number) => {
        const m = MEDALS[rank];
        const shine = c.createLinearGradient(x, y, x + PILL.w, y + PILL.h);
        shine.addColorStop(0, m?.[0] ?? INK.pill);
        shine.addColorStop(1, m?.[1] ?? INK.pill);
        box(x, y, PILL.w, PILL.h, PILL.h / 2, () => fill(shine, x, y, PILL.w, PILL.h));
        text(ordinal(rank), x + PILL.w / 2, y + PILL.h / 2 + 1, { size: 24, weight: 800, color: m?.[2] ?? INK.soft, align: 'center' });
    };
    /** The site's logo style: a white outline that follows the logo's own shape. */
    const logo = (img: HTMLImageElement, x: number, y: number, size: number) => {
        const k = size / Math.max(img.width, img.height);
        const w = img.width * k;
        const h = img.height * k;
        const white = document.createElement('canvas');
        white.width = Math.ceil(w);
        white.height = Math.ceil(h);
        const wc = white.getContext('2d')!;
        wc.drawImage(img, 0, 0, w, h);
        wc.globalCompositeOperation = 'source-in';
        wc.fillStyle = '#fff';
        wc.fillRect(0, 0, w, h);
        const left = x + (size - w) / 2;
        const up = y + (size - h) / 2;
        for (let i = 0; i < 16; i++) c.drawImage(white, left + 2.5 * Math.cos((i * Math.PI) / 8), up + 2.5 * Math.sin((i * Math.PI) / 8));
        c.drawImage(img, left, up, w, h);
    };

    // League and team
    let y = PAD + 20;
    if (d.kicker) {
        text(d.kicker, PAD, y, { size: 26, color: INK.soft });
        y += 44;
    }
    text(d.leagueName, PAD, y, { size: 36, min: 26, color: INK.soft, max: W - 2 * PAD });
    y += 72;
    const [c1, c2] = d.colors;
    let nameX = PAD;
    if (c1) {
        const r = 28;
        const cx = PAD + r;
        const split = c.createLinearGradient(cx - r, y - r, cx + r, y + r);
        split.addColorStop(0.5, c1);
        split.addColorStop(0.5, c2 ?? c1);
        c.beginPath();
        c.arc(cx, y, r, 0, 2 * Math.PI);
        c.fillStyle = split;
        c.fill();
        nameX += 2 * r + 20;
    }
    text(d.teamName, nameX, y + 2, { size: 64, min: 36, weight: 800, max: W - PAD - nameX });

    // Highlights
    const half = (W - 2 * PAD - 16) / 2;
    d.highlights.forEach((h, i) => {
        // One left over at the end takes the whole line.
        const tileW = i % 2 === 0 && i === d.highlights.length - 1 ? W - 2 * PAD : half;
        const x = PAD + (i % 2) * (half + 16);
        const ty = top + Math.floor(i / 2) * 172;
        const img = logos[i];
        box(x, ty, tileW, 156, 20, () => {
            fill(INK.box, x, ty, tileW, 156);
            fill(h.stripe ?? INK.pill, x, ty, 8, 156);
        });
        const side = h.rank ? PILL.w + 16 : img ? 76 : 0;
        text(h.label, x + 30, ty + 34, { size: 24, color: INK.soft, max: tileW - 54 - side });
        text(h.name, x + 30, ty + 80, { size: 34, min: 24, weight: 800, max: tileW - 54 - side });
        text(h.detail, x + 30, ty + 124, { size: 24, color: INK.soft, max: tileW - 54 });
        if (h.rank) medal(h.rank, x + tileW - 20 - PILL.w, ty + 18);
        else if (img) logo(img, x + tileW - 20 - 60, ty + 18, 60);
    });

    // Scoring potential
    if (d.total) {
        y = potentialTop + 30;
        let x = PAD + text(d.totalName ?? `Scoring potential${d.scoreName ? ` ${d.scoreName}` : ''}`, PAD, y, { size: 32, weight: 700 }) + 24;
        x += text(d.total.score, x, y, { size: d.totalName ? 60 : 48, weight: 700, family: NUMBERS }) + 24;
        if (d.total.rank) {
            medal(d.total.rank, x, y - PILL.h / 2);
            x += PILL.w + 16;
        }
        if (d.note) text(d.note, PAD, y + 50, { size: 24, color: INK.soft, max: W - 2 * PAD });
        if (d.total.note) text(d.total.note, x, y, { size: 26, min: 18, color: INK.soft, max: W - PAD - x });
    }

    y = eventsTop;
    if (d.roster) {
        const w = (W - 2 * PAD - 3 * 12) / 4;
        d.events.forEach((e, i) => {
            const ex = PAD + i * (w + 12);
            box(ex, y, w, 96, 16, () => fill(INK.box, ex, y, w, 96));
            text(e.name, ex + w / 2, y + 28, { size: 24, color: INK.soft, align: 'center' });
            text(e.score ?? '–', ex + w / 2, y + 64, { size: 32, weight: 700, family: NUMBERS, align: 'center' });
        });
        y += totalsHeight;
        const perColumn = Math.ceil(d.roster.length / 2);
        d.roster.forEach((g, i) => {
            const gx = PAD + Math.floor(i / perColumn) * (half + 16);
            const gy = y + (i % perColumn) * rosterRow;
            const img = rosterLogos[i];
            if (img) logo(img, gx + 4, gy + 12, 48);
            text(g.name, gx + 72, gy + 24, { size: 28, min: 22, weight: 700, max: half - 76 });
            text(g.team.shortName, gx + 72, gy + 56, { size: 22, color: INK.soft, max: half - 76 });
        });
    }
    const namesX = PAD + 270;
    (d.roster ? [] : d.events).forEach((e, i) => {
        const h = eventHeights[i] - 14;
        text(e.name, PAD, y + 40, { size: 28, min: 22, weight: 800, max: e.score ? undefined : 250 });
        // A real score has a third decimal, so it starts a little sooner.
        if (e.score) text(e.score, PAD + (e.score.length > 5 ? 50 : 56), y + 40, { size: 30, weight: 700, family: NUMBERS });
        if (e.rank) medal(e.rank, PAD + 176, y + 40 - PILL.h / 2);
        const perLine = Math.min(PER_LINE, e.gymnasts.length);
        const w = (W - PAD - namesX - (perLine - 1) * 4) / perLine;
        box(namesX, y, W - PAD - namesX, h, 16, () =>
            e.gymnasts.forEach((g, n) => {
                const gx = namesX + (n % PER_LINE) * (w + 4);
                const gy = y + Math.floor(n / PER_LINE) * 92;
                fill(INK.box, gx, gy, w, 88);
                fill(g.stripe, gx, gy + 82, w, 6);
                text(g.name, gx + 12, gy + 28, { size: 24, min: 17, weight: 800, max: w - 20 });
                text(g.detail, gx + 12, gy + 58, { size: 22, color: INK.soft, family: e.words ? WORDS : NUMBERS, max: w - 20 });
            })
        );
        y += eventHeights[i];
    });

    // Where it's from
    if (mark) box(PAD, H - 82, 40, 40, 10, () => c.drawImage(mark, PAD, H - 82, 40, 40));
    text('Gymcord Fantasy', PAD + (mark ? 54 : 0), H - 61, { size: 26, weight: 700, color: INK.soft });

    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The image came out empty.'))), 'image/png'));
}

const asFile = (blob: Blob, fileName: string) => new File([blob], fileName, { type: blob.type });

/** Phones and tablets with a share menu that takes pictures. */
export const canShareImage = (blob: Blob, fileName: string) => window.matchMedia('(pointer: coarse)').matches && Boolean(navigator.canShare?.({ files: [asFile(blob, fileName)] }));

export const canCopyImage = () => typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write);

/** Copies a PNG and says whether it worked: browsers can refuse. */
export async function copyImage(blob: Blob) {
    try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return true;
    } catch {
        return false;
    }
}

/**
 * Hands over an image. Phones and tablets get their own share sheet, which can save it to photos; computers download it.
 * A phone that won't share pictures downloads it too.
 */
export async function shareImage(blob: Blob, fileName: string) {
    if (canShareImage(blob, fileName)) {
        try {
            await navigator.share({ files: [asFile(blob, fileName)] });
            return;
        } catch (e) {
            // They closed the share sheet.
            if (e instanceof DOMException && e.name === 'AbortError') return;
        }
    }
    downloadFile(blob, fileName);
}
