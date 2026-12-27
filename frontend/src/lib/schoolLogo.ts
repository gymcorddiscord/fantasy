/** The logo with its white outline already drawn in (scripts/outline_logos.py): 'logos/lsu.png' becomes '<site>/logos/outlined/lsu.png'. */
export const schoolLogoSrc = (logoUrl: string) => `${import.meta.env.BASE_URL}${logoUrl.replace(/^logos\//, 'logos/outlined/')}`;
