import type { Gymnast, LeagueMembership, NcaaTeam } from './api';
import { draftHeadline, LOGOS, placeColumns, seasonHeadline, type Drafting, type SeasonSoFar } from './allTeams';
import { logoCloud } from './logoCloud';
import { schoolLogoSrc } from './schoolLogo';
import { iconOn } from './teamColors';

/** What people can leave out of each picture of all their teams. */
export type DraftPart = 'schools' | 'conferences' | 'repeated' | 'leagues' | 'picks' | 'different' | 'freshmen' | 'elite' | 'state' | 'major';
export type SeasonPart = 'places' | 'scorer' | 'best' | 'wins' | 'tens';

export type AllTeamsPicture =
    | { kind: 'drafting'; year: number; d: Drafting; show: ReadonlySet<DraftPart> }
    | { kind: 'performance'; year: number; x: SeasonSoFar; scorer: Gymnast | undefined; show: ReadonlySet<SeasonPart>; /** A league's icon as SVG, in the color `currentColor` stands for. */ iconOf: (m: LeagueMembership) => string | null };

// Always the dark look, like every shared picture.
const INK = { page: '#0a0a13', text: '#f5f5fa', soft: '#c3c3d9', line: '#2c2c42', gold: '#e0b341' };
const GRAYS = ['#f5f5fa', '#b9b7d0', '#85819f', '#5c5877', '#3c3952'];
const W = 1080;
const PAD = 56;
const ROW = 68;
const FONT = '"M PLUS 1p", sans-serif';

const loadImage = (src: string) =>
    new Promise<HTMLImageElement | null>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
const logoOf = (t: NcaaTeam) => (t.logoUrl ? loadImage(schoolLogoSrc(t.logoUrl)) : Promise.resolve(null));

type Row = { label: string; value: string; team?: NcaaTeam; wide?: boolean };
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function draftRows(d: Drafting, show: ReadonlySet<DraftPart>): Row[] {
    const first = d.repeated[0];
    const level = d.repeated.filter((o) => o.teams.length === first?.teams.length);
    const rows: (Row | false | null | undefined)[] = [
        show.has('repeated') && first && {
            label: 'Most drafted',
            value: level.length > 2 ? `${level.length} gymnasts, each on ${first.teams.length} teams` : `${level.map(({ g }) => `${g.firstName} ${g.lastName}`).join(' and ')}, on ${first.teams.length} teams`,
            team: level.length === 1 ? first.g.team : undefined,
            wide: true
        },
        show.has('leagues') && { label: 'Leagues', value: String(d.teams) },
        show.has('picks') && { label: 'Picks', value: String(d.picks) },
        show.has('different') && { label: 'Different gymnasts', value: String(d.different) },
        show.has('freshmen') && d.freshmen > 0 && { label: 'Freshmen', value: String(d.freshmen) },
        show.has('elite') && d.elite > 0 && { label: 'Competed elite', value: String(d.elite) },
        show.has('state') && d.states[0] && { label: 'Top state', value: `${d.states[0].n} from ${d.states[0].name}` },
        show.has('major') && d.major && { label: 'Top major', value: `${d.major.n} in ${d.major.name}`, wide: d.major.name.length > 14 }
    ];
    return rows.filter((r): r is Row => Boolean(r));
}
export function seasonRows(x: SeasonSoFar, scorer: Gymnast | undefined, show: ReadonlySet<SeasonPart>): Row[] {
    const top = x.scorers[0];
    const rows: (Row | false | null | undefined)[] = [
        show.has('scorer') && top && scorer && { label: 'Top scorer', value: `${scorer.firstName} ${scorer.lastName}, ${top.points.toFixed(3)} on ${plural(top.teams, 'team')}`, team: scorer.team, wide: true },
        show.has('best') && x.best && !seasonHeadline(x).best && { label: 'Best week', value: `${x.best.total.toFixed(3)}, ${x.best.m.teamName}`, wide: true },
        show.has('wins') && x.wins > 0 && { label: 'Weekly wins', value: String(x.wins) },
        show.has('tens') && x.tens > 0 && { label: 'Perfect 10s', value: String(x.tens) }
    ];
    return rows.filter((r): r is Row => Boolean(r));
}

/** What the picture says, for screen readers. */
export function pictureText(p: AllTeamsPicture): string {
    const title = p.kind === 'drafting' ? draftHeadline(p.d, 'I').title : seasonHeadline(p.x, 'I').title;
    const rows = p.kind === 'drafting' ? draftRows(p.d, p.show) : seasonRows(p.x, p.scorer, p.show);
    return [title, ...rows.map((r) => `${r.label}: ${r.value}`)].map((t) => `${t}.`).join(' ');
}

/** Draws your teams as a PNG in the browser. No league names and no other people in it. */
export async function drawAllTeams(p: AllTeamsPicture): Promise<Blob> {
    const schools = p.kind === 'drafting' && p.show.has('schools') ? p.d.schools.slice(0, LOGOS) : [];
    const columns = p.kind === 'performance' && p.show.has('places') ? placeColumns(p.x.places) : [];
    const rows = p.kind === 'drafting' ? draftRows(p.d, p.show) : seasonRows(p.x, p.scorer, p.show);
    const conferences = p.kind === 'drafting' && p.show.has('conferences') ? p.d.conferences : [];
    const head = p.kind === 'drafting' ? draftHeadline(p.d, 'I') : seasonHeadline(p.x, 'I');
    const kicker = p.kind === 'drafting' ? `My ${p.year} drafts` : p.x.over ? `My ${p.year} season` : p.x.practice === p.x.places.length ? `My ${p.year} practice week` : `My ${p.year} season, ${p.x.live ? `Week ${p.x.week} so far` : `through Week ${p.x.week}`}`;

    const icons = new Map<number, HTMLImageElement | null>();
    const [logos, rowLogos, mark] = await Promise.all([
        Promise.all(schools.map((x) => logoOf(x.team))),
        Promise.all(rows.map((r) => (r.team ? logoOf(r.team) : null))),
        loadImage(`${import.meta.env.BASE_URL}icon-192.png`),
        ...columns.flatMap((col) =>
            col.leagues.map(async (m) => {
                const svg = p.kind === 'performance' ? p.iconOf(m) : null;
                icons.set(m.id, svg ? await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`) : null);
            })
        ),
        ...[400, 700, 800].map((w) => document.fonts.load(`${w} 24px ${FONT}`).catch(() => []))
    ]);

    const canvas = document.createElement('canvas');
    const c = canvas.getContext('2d')!;
    const font = (size: number, weight = 400) => (c.font = `${weight} ${size}px ${FONT}`);

    // The headline takes up to three lines.
    font(62, 800);
    const wrap = (max: number) => {
        const lines: string[] = [];
        for (const word of head.title.split(' ')) {
            const longer = `${lines.at(-1)} ${word}`;
            if (lines.length > 0 && c.measureText(longer).width <= max) lines[lines.length - 1] = longer;
            else lines.push(word);
        }
        return lines;
    };
    let lines = wrap(W - 2 * PAD);
    // About as long as each other, so no word is left on its own.
    for (let max = W - 2 * PAD - 40; lines.length > 1 && max > 300 && wrap(max).length === lines.length; max -= 40) lines = wrap(max);
    const cloud = logoCloud(schools, W - 2 * PAD, 1.5);
    const caption = p.kind === 'drafting' && p.d.schools.length > LOGOS ? `My top ${LOGOS} of ${p.d.schools.length} schools` : null;
    const ICON = 104;
    const GAP = 14;
    const MOST = 6;
    // One place on its own lies down, so the picture isn't mostly empty.
    const lying = columns.length === 1;
    const tallest = lying ? 1 : Math.max(0, ...columns.map((x) => Math.min(x.leagues.length, MOST)));
    const stack = tallest * (ICON + GAP) + (!lying && columns.some((x) => x.leagues.length > MOST) ? 44 : 0);

    // One after the other, half a line each unless it's wide.
    let line = 0;
    let half = false;
    const spots = rows.map((r, i) => {
        // One on its own takes the whole line.
        const wide = r.wide || (!half && (rows[i + 1] ? Boolean(rows[i + 1].wide) : true));
        if (wide && half) {
            line++;
            half = false;
        }
        const at = { line, x: half ? 1 : 0, wide };
        if (wide || half) line++;
        half = !wide && !half;
        return at;
    });
    const rowLines = line + (half ? 1 : 0);

    let y = PAD + 16;
    const top = {
        title: (y += 30),
        sub: (y += lines.length * 74),
        body: (y += head.detail ? 52 : 8)
    };
    y += cloud.height > 0 ? 24 + cloud.height + (caption ? 64 : 24) : 0;
    const confTop = y;
    y += conferences.length > 0 ? 100 : 0;
    const stackTop = y + 30;
    y += columns.length > 0 ? stack + 120 : 0;
    const rowsTop = y;
    y += rowLines * ROW + 28;
    const H = Math.round(y + 40 + PAD - 12);

    canvas.width = W;
    canvas.height = H;
    c.textBaseline = 'middle';
    c.fillStyle = INK.page;
    c.fillRect(0, 0, W, H);
    /** Text that gets smaller, then loses its end, to fit. Returns its width. */
    const text = (s: string, x: number, at: number, o: { size: number; weight?: number; color?: string; max?: number; min?: number; align?: CanvasTextAlign }) => {
        let size = o.size;
        const max = o.max ?? W;
        font(size, o.weight);
        while (c.measureText(s).width > max && size > (o.min ?? o.size)) font(--size, o.weight);
        let shown = s;
        while (c.measureText(shown).width > max && shown.length > 1) shown = `${shown.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
        c.fillStyle = o.color ?? INK.text;
        c.textAlign = o.align ?? 'left';
        c.fillText(shown, x, at);
        return c.measureText(shown).width;
    };
    const box = (x: number, at: number, w: number, h: number, r: number, color: string) => {
        c.beginPath();
        c.roundRect(x, at, w, h, r);
        c.fillStyle = color;
        c.fill();
    };

    text(kicker, PAD, PAD + 16, { size: 32, color: INK.soft });
    lines.forEach((l, i) => text(l, PAD, top.title + 42 + i * 74, { size: 62, weight: 800, max: W - 2 * PAD }));
    if (head.detail) text(head.detail, PAD, top.sub + 30, { size: 32, color: INK.soft, max: W - 2 * PAD });

    cloud.spots.forEach((s, i) => {
        const img = logos[schools.findIndex((x) => x.team === s.team)] ?? null;
        const at = { x: PAD + s.x, y: top.body + 24 + s.y };
        if (img) c.drawImage(img, at.x, at.y, s.size, s.size);
        else text(schools[i].team.shortName, at.x + s.size / 2, at.y + s.size / 2, { size: 26, min: 14, max: s.size, align: 'center' });
    });
    if (caption) text(caption, W / 2, top.body + 24 + cloud.height + 34, { size: 30, color: INK.soft, align: 'center' });

    if (conferences.length > 0) {
        const total = conferences.reduce((n, x) => n + x.n, 0);
        const room = W - 2 * PAD - 4 * (conferences.length - 1);
        let x = PAD;
        conferences.forEach((q, i) => {
            const w = (room * q.n) / total;
            box(x, confTop, w, 22, 4, GRAYS[i]);
            x += w + 4;
        });
        // Names as big as fits them all on one line.
        let size = 31;
        const width = () => {
            font(size);
            return conferences.reduce((n, q) => n + 30 + c.measureText(`${q.name} `).width, 0) + (font(size, 700), conferences.reduce((n, q) => n + c.measureText(String(q.n)).width, 0));
        };
        while (width() > W - 2 * PAD - 16 * conferences.length && size > 16) size--;
        const gap = conferences.length > 1 ? Math.min(56, (W - 2 * PAD - width()) / (conferences.length - 1)) : 0;
        x = PAD;
        conferences.forEach((q, i) => {
            c.beginPath();
            c.arc(x + 9, confTop + 54, 9, 0, 2 * Math.PI);
            c.fillStyle = GRAYS[i];
            c.fill();
            x += 30;
            x += text(`${q.name} `, x, confTop + 55, { size, color: INK.soft });
            x += text(String(q.n), x, confTop + 55, { size, weight: 700 }) + gap;
        });
    }

    if (columns.length > 0) {
        const w = lying ? W - 2 * PAD : Math.min((W - 2 * PAD - 16 * (columns.length - 1)) / columns.length, 240);
        const bottom = stackTop + stack;
        columns.forEach((col, i) => {
            const x = PAD + i * (w + 16);
            const middle = x + w / 2;
            col.leagues.slice(0, MOST).forEach((m, k) => {
                const ty = bottom - (lying ? 1 : k + 1) * (ICON + GAP);
                const middle = lying ? PAD + ICON / 2 + k * (ICON + GAP) : x + w / 2;
                box(middle - ICON / 2, ty, ICON, ICON, 22, m.teamColor2 ?? '#27273d');
                const img = icons.get(m.id);
                if (img) c.drawImage(img, middle - 32, ty + ICON / 2 - 32, 64, 64);
            });
            if (col.leagues.length > MOST) text(`+${col.leagues.length - MOST}`, lying ? PAD + MOST * (ICON + GAP) + 30 : middle, lying ? bottom - GAP - ICON / 2 : bottom - MOST * (ICON + GAP) - 20, { size: 30, color: INK.soft, align: 'center' });
            box(x, bottom, w, 4, 2, col.rank === 1 ? INK.gold : INK.line);
            text(col.label, lying ? PAD : middle, bottom + 36, { size: 32, weight: col.rank === 1 ? 700 : 400, color: col.rank === 1 ? INK.text : INK.soft, align: lying ? 'left' : 'center' });
        });
    }

    const halfWidth = (W - 2 * PAD - 44) / 2;
    rows.forEach((r, i) => {
        const s = spots[i];
        const x = PAD + s.x * (halfWidth + 44);
        const w = s.wide ? W - 2 * PAD : halfWidth;
        const at = rowsTop + s.line * ROW;
        box(x, at, w, 2, 0, INK.line);
        const label = text(r.label, x, at + ROW / 2 + 1, { size: 32, color: INK.soft });
        const img = rowLogos[i];
        const value = text(r.value, x + w, at + ROW / 2 + 1, { size: 32, min: 24, weight: 700, max: w - label - 24 - (img ? 60 : 0), align: 'right' });
        if (img) c.drawImage(img, x + w - value - 58, at + ROW / 2 - 23, 46, 46);
    });

    const foot = H - PAD - 8;
    if (mark) {
        c.save();
        c.beginPath();
        c.roundRect(PAD, foot - 20, 40, 40, 10);
        c.clip();
        c.drawImage(mark, PAD, foot - 20, 40, 40);
        c.restore();
    }
    text('Gymcord Fantasy', PAD + 54, foot, { size: 28, weight: 700, color: INK.soft });
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture came out empty'))), 'image/png'));
}

/** The color a league's icon has on its badge, the same as components/LeagueBadge.tsx. */
export const badgeColor = (m: LeagueMembership) => (m.teamColor1 && m.teamColor2 ? iconOn(m.teamColor1, m.teamColor2) : m.teamColor1 || INK.text);
