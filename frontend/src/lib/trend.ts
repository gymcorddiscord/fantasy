/** Straight line of best fit through the weeks. Skips nulls; needs three weeks, since two points always make a line. */
export function trendOf(values: (number | null)[]): { perWeek: number; values: number[] } | null {
    const pts = values.flatMap((v, i) => (v == null ? [] : [[i, v] as const]));
    if (pts.length < 3) return null;
    const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const perWeek = pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
    return { perWeek, values: values.map((_, i) => my + perWeek * (i - mx)) };
}
