/** Version history shown on #/updates. Add an entry (newest first) with every release; the footer version comes from RELEASES[0]. Keep lines short, in plain words. */
export interface Release { version: string; date: string; changes: string[]; }
export const RELEASES: Release[] = [
    { version: 'v0.3.0', date: '2026-12-22', changes: [
        'Pop-ups open full screen on phones, and the page behind them stays still.',
        'Autodraft leagues show a countdown to the draft on the league page.',
        'Add the Gymcord list to your draft list in one tap.',
        'Times show in your own time zone.',
        'Hosts have to schedule the autodraft by Jan 7 at noon ET.',
        'Gymnast stats load faster and show 200 at a time.',
        'Fonts now load from Gymcord, not Google.',
        'Version history page (this one).'
    ] },
    { version: 'v0.2.0', date: '2026-12-21', changes: [
        'Weekly lineups with a Friday lock, a leaderboard, and analytics.',
        'Waiver wire, injury trade requests and trade history.',
        'Autodraft with your own draft list.',
        'League info page with your league\u2019s rules.',
        'School logos and a public gymnast stats page.',
        'Log in with Discord from the home page.'
    ] }
];
export const CURRENT_VERSION = RELEASES[0].version;
