/** The last page open before gymnast stats, so its Back link works however people got there. Forgotten on refresh. */
let lastPage: string | null = null;

/** The same for All your teams, whose own links come back to it. */
let beforeTeams: string | null = null;

export function rememberPage(path: string) {
    if (!path.startsWith('/all-teams')) beforeTeams = path;
    if (!/^\/(public\/)?gymnasts/.test(path)) lastPage = path;
}

export const pageBeforeTeams = () => beforeTeams ?? '/home';
export const pageBeforeStats = () => lastPage ?? '/home';
