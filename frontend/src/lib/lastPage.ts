/** The last page open before gymnast stats, so its Back link works however people got there. Forgotten on refresh. */
let lastPage: string | null = null;

export function rememberPage(path: string) {
    if (!/^\/(public\/)?gymnasts/.test(path)) lastPage = path;
}

export const pageBeforeStats = () => lastPage ?? '/home';
