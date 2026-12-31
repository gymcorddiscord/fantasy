import type { LeagueIcon } from './api';

/**
 * What the two What's new pop-ups say (whatsNew.ts for everyone, hostNews.ts for league hosts).
 * The Gymcord home page shows the newer of the two lists: each build writes it to news.json (vite.config.ts).
 * That page is public, so keep anything only members should know out of here. Only types can be imported here, because the build reads this file.
 */
export interface NewsItem<Place = never> {
    /** The news in a few words, in bold, with a period. */
    title: string;
    /** A sentence or two about it, the way you'd tell a friend. */
    text: string;
    betaOnly?: boolean;
    /** Somewhere "Show me" can go (lib/hostNews.ts). */
    show?: Place;
}
export interface NewsSection<Place = never> {
    title: string;
    /** Real colors or league icons shown under the heading. */
    colors?: string[];
    icons?: LeagueIcon[];
    items: NewsItem<Place>[];
}

/** Team color labels and league icons to show. They have to exist in teamColors.ts and leagueIcons.tsx. */
export const NEWS_SECTIONS: NewsSection[] = [
    {
        title: 'New league formats',
        items: [
            { title: 'Versus leagues are here.', text: 'Your league splits into two sides that compete for the best combined score. Try Europe vs North America, or Millennials vs Gen Z.' },
            { title: 'So are Duel leagues.', text: 'You and a partner add your scores together and take on every other pair. Choose a friend you can blame.' },
            { title: 'Conference only leagues.', text: 'Hosts can limit the draft to one conference. It’s a B1G update, wait until you SEC it.' },
            { title: 'Freshmen only leagues.', text: 'Predict who’s the next Avery Neff or Kailin Chio.' },
            { title: 'One and done leagues.', text: 'You get one gymnast from each school, so choose your Sooner carefully.' },
            { title: 'Where to find them.', text: 'Hosts can set these up when they create a league, or later in League settings.' }
        ]
    },
    {
        title: 'More colors and icons',
        colors: ['Maroon', 'Burnt orange', 'Tan', 'Brown', 'Forest', 'Sky', 'Ocean', 'Royal', 'Navy', 'Grape'],
        icons: ['vault', 'beam', 'leotard', 'perfect-10', 'hair-bow'],
        items: [
            { title: '10 more team colors.', text: 'They’re real college team colors. You can change yours in Team settings.' },
            { title: '13 more league icons.', text: 'There’s a leotard and a hair bow, and the unicorn looks like a unicorn now. More coming soon!' }
        ]
    },
    {
        title: 'Other changes',
        items: [
            { title: 'Bookmark gymnasts in a live draft.', text: 'When it’s your turn, the next one on your list is at the top.' },
            { title: 'Let the site pick your lineup.', text: 'Tap the three dots on Lineups, then Select top. It puts up your best healthy gymnasts.' }
        ]
    }
];

/** Anyone whose account is newer than this never saw the site without these, so they don't get the pop-up. */
export const NEWS_DATE = '2026-12-23';

export type Place = 'wheel' | 'alias' | 'themes' | 'each' | 'slow' | 'pool' | 'spec' | 'teams';

export const HOST_NEWS: { date: string; sections: NewsSection<Place>[] } = {
    date: '2026-12-31',
    sections: [
        {
            title: 'New kinds of drafts',
            items: [
                { title: 'Wheelie drafts.', text: 'Players spin a wheel for a theme, a school or a gymnast. Bad pick? Blame the wheel.', show: 'wheel' },
                { title: 'Alias leagues.', text: 'Players draft names (e.g. Pokemon, ice skaters, female basketball players), then find out which gymnasts they got when the draft ends.', show: 'alias' },
                { title: 'Theme rounds.', text: 'Each round has its own theme, like all freshmen. You choose them, or a wheel does.', show: 'themes' },
                { title: 'Every team has one of each.', text: 'You choose the list, like a senior and a transfer, to draft in any round.', show: 'each' },
                { title: 'Slow drafts.', text: 'Everyone gets up to 12 hours per pick, so nobody has to find a free night.', show: 'slow' },
                { title: 'Choose who can be drafted.', text: 'Pick schools, paste a list, or leave out gymnasts each player has on other teams.', show: 'pool' }
            ]
        },
        {
            title: 'More for hosts',
            items: [
                { title: 'Spec mode.', text: 'Share a link so Gymcord members can watch your live or slow draft.', show: 'spec' },
                { title: 'Set how many teams can join.', text: 'More people want in? Make room, even after you’ve posted on Discord.', show: 'teams' }
            ]
        }
    ]
};

/** For the Gymcord home page: the newest list's first few items, without what only the test site has. */
export function homePageNews() {
    const newest = HOST_NEWS.date >= NEWS_DATE ? HOST_NEWS : { date: NEWS_DATE, sections: NEWS_SECTIONS };
    const items = (newest.sections as NewsSection<unknown>[]).flatMap((s) => s.items).filter((i) => !i.betaOnly);
    return { date: newest.date, items: items.slice(0, 3).map(({ title, text }) => ({ title, text })) };
}
