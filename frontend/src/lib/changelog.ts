import { IS_TEST_SITE } from './season';

/**
 * Version history shown on #/updates. Add an entry (newest first) with every
 * release. The footer shows the first entry's version (version.ts).
 * Only the Updates page may import this file: it's big, and every other page would have to download it too.
 * Keep each line short and in plain words: what a player or host will notice.
 * Bugs go in their own lists, never in `changes`. Leave out a list with nothing in it.
 */
export interface Release {
    version: string;
    date: string; // YYYY-MM-DD
    changes?: string[]; // new or different on purpose
    designFixes?: string[]; // it looked wrong: layout, spacing, cut off, covered, jumping
    fixes?: string[]; // it did the wrong thing
}

// The practice live draft only exists on the test site, so the live site doesn't announce it yet.
const TEST_SITE_RELEASES: Release[] = [
    { version: 'v0.3.4', date: '2026-12-22', changes: [
        'Try a practice live draft from your league\u2019s Draft tab: teams take turns picking on a clock.'
    ] }
];

// Live drafts between players: test site only until LIVE_DRAFTS (lib/liveDraft.ts) is turned on for the live site.
const LIVE_DRAFT_RELEASE: Release = {
    version: 'v0.3.16', date: '2026-12-22', changes: [
        'New league option: Live draft. Everyone comes to the site at the time you set and takes turns picking on a clock.',
        'If a player can\u2019t make it, the site picks from their draft list.',
        'League hosts can pause, take back the last pick, or pick for a team.'
    ]
};

const PRACTICE_RELEASE: Release = {
    version: 'v0.3.19', date: '2026-12-22', changes: [
        'Practice drafts now show only in live draft leagues, where you can try one before the real draft.'
    ]
};

// The live site got announcing in v0.3.57, with its own entry.
const DISCORD_RELEASE: Release = {
    version: 'v0.3.29', date: '2026-12-22', changes: [
        'League hosts can announce an autodraft or live draft league on Discord, from League info.',
        'Announced leagues get a private Discord channel. Players are added when they join.',
        'Leagues can have a team limit.'
    ]
};

// Live drafts are test site only for now, so the live site doesn't announce this yet.
const DRAFT_ROOM_RELEASE: Release = {
    version: 'v0.3.32', date: '2026-12-22', changes: [
        'In a live draft, Gymnasts, Draft board, Draft list and Teams are now tabs in one place, and players go by their Discord username.',
        'All lists the best all-arounders first, and you can filter by class, division or conference, or hide injured gymnasts.',
        'Reorder your draft list during the draft: drag gymnasts, or tap a number and type a new spot.',
        'The top shows about how long the whole draft has left.'
    ]
};

const TURN_SOUND_RELEASE: Release = {
    version: 'v0.3.35', date: '2026-12-22', changes: [
        'In a live draft, a sound plays when it\u2019s your turn. You can mute it at the top of the page.'
    ]
};

const DRAFT_FINISH_RELEASE: Release = {
    version: 'v0.3.43', date: '2026-12-22', changes: [
        'When a live draft ends, you see your scoring potential on each event and the gymnasts behind it, with a little confetti.',
        'It also shows your most drafted school, best event, top all-arounder and top freshman.',
        'Tap Share to save it as a picture with your league and team name on top.',
        'When you create a league with a live draft, the draft time starts at 20 minutes from now. You can change it.'
    ], designFixes: [
        'Send feedback is now a button at the bottom of the page instead of floating over it.'
    ]
};

const DRAFT_STATS_RELEASE: Release = {
    version: 'v0.3.37', date: '2026-12-22', changes: [
        'In a live draft, tap a gymnast\u2019s name to see her stats. The clock and a Draft button stay in view.',
        'It\u2019s easier to draft from your draft list. The Draft buttons are always there, and turn on when it\u2019s your turn.',
        'The Gymnasts tab is now called Draft pool, and Draft board is the last tab.',
        'The Team tab shows what each team could score on every event.',
        'The names at the top of the draft board stay in view as you scroll, and it opens on the current pick.'
    ]
};

const DRAFT_DESIGN_RELEASE: Release = {
    version: 'v0.3.36', date: '2026-12-22', changes: [
        'In a live draft, every gymnast has a Draft button when it\u2019s your turn.',
        'More gymnasts fit on the screen, and the clock and tabs stay at the top as you scroll.',
        'Your draft list now shows scores, and icons mark who\u2019s injured or already on your list.',
        'Injured gymnasts are hidden from the Gymnasts tab until you choose to show them.'
    ]
};

const DRAFT_CHECKS_RELEASE: Release = {
    version: 'v0.3.41', date: '2026-12-22', changes: [
        'Live drafts use less data. When your turn is more than 2 picks away, other teams\u2019 picks can take up to 5 seconds to show.'
    ]
};

// Test site only until the live site's switch is on (membership_settings.live_mode).
const MEMBERS_ONLY_RELEASE: Release = {
    version: 'v0.3.38', date: '2026-12-22', changes: [
        'Playing is now only for members of the Gymcord Discord. Log in with the Discord account you use there.'
    ]
};

export const RELEASES: Release[] = [
    { version: 'v0.3.360', date: '2027-01-02', changes: [
        'Twelve new themes: gymnasts from California, Texas, Florida, Ohio, Pennsylvania or Canada, gymnasts who stayed in-state for college, gymnasts from schools with cat, bird, bear or dog mascots, and gymnasts with the same first and last initial.',
        'Hosts can put them on a theme wheel, use them for theme rounds, or make a draft pool out of them.',
        'Wheelie leagues still have only Division I in the draft pool at first. Hosts can now add Divisions II and III under \u201cWho can be drafted?\u201d'
    ] },
    { version: 'v0.3.358', date: '2027-01-02', designFixes: [
        'The bot\u2019s slow draft messages were missing a period after the draft room link.'
    ] },
    { version: 'v0.3.356', date: '2027-01-02', changes: [
        'Ten new league icons: a Ferris wheel for wheel leagues, a boxing glove for Duel and Versus and a speedy snail for slow drafts, plus a checklist, pennant, detective, map pin, castle, cat and dog.',
        'The evergreen tree, the moon and stars and the student are gone from the list. No league was using them.',
        'Hosts can change their league\u2019s icon in League settings.'
    ] },
    { version: 'v0.3.355', date: '2027-01-02', changes: [
        'In your list of leagues, a shield after the league\u2019s name marks the ones you host.'
    ] },
    { version: 'v0.3.354', date: '2027-01-02', changes: [
        'League hosts can have the bot post a live draft\u2019s picks in the league\u2019s private Discord channel. It posts after every round, includes anything people spun, and doesn\u2019t ping anyone.',
        'It\u2019s off until the league host turns it on, when creating a league or under Draft in League settings.'
    ] },
    { version: 'v0.3.352', date: '2027-01-02', changes: [
        'Injury trades now have their own checkbox in League settings and when you create a league. Before, you only saw it with the waiver wire on and host-approved trades off. Nothing changes for leagues that are already set up.',
        'When you turn off host-approved trades but keep the waiver wire, injury trades stay on until you turn them off too.'
    ], fixes: [
        'In leagues with host-approved trades and no waiver wire, League info said you could only ask for a swap if a gymnast was injured. You can ask for any reason once Week 1 locks.'
    ] },
    { version: 'v0.3.351', date: '2027-01-02', changes: [
        'New private league channels on Discord now go in the Fantasy Leagues 4/4 category. Channels that are already there stay where they are.'
    ] },
    { version: 'v0.3.349', date: '2027-01-02', changes: [
        'League hosts can now post their league to Gymcord from the More menu, while it has open spots and hasn\u2019t drafted. If the post is already up, they can edit it there.'
    ] },
    { version: 'v0.3.348', date: '2027-01-02', changes: [
        'Host-approved trades now says that it includes injury trades, in League settings and when you create a league. League settings also says when teams can start asking for them.',
        'The checkbox that removes inactive teams moved up, next to the other checkboxes.'
    ] },
    { version: 'v0.3.347', date: '2027-01-02', changes: [
        'On phones, the \u2022\u2022\u2022 menu in a live draft can turn autopick on and off. In a gymnast wheel draft, it\u2019s called \u201cSpin for me\u201d.'
    ] },
    { version: 'v0.3.346', date: '2027-01-02', changes: [
        'On All teams, you can open more of each list: most drafted gymnasts, top scorers, home states, and every school with its number of picks.'
    ], designFixes: [
        'All teams no longer flickers when it opens.'
    ] },
    { version: 'v0.3.345', date: '2027-01-01', changes: [
        'If you leave Gymcord Fantasy open and come back later, it gets the newest version by itself, with your filters still on. Before, you had to refresh the page.',
        'After half an hour away, your page also loads the latest picks, trades and scores. It waits if you\u2019re in a live draft, have a pop-up open or are typing something.'
    ] },
    { version: 'v0.3.344', date: '2027-01-01', changes: [
        'On All teams, the schools you drafted most now stand out more: their logos are much bigger than the rest. It\u2019s the same in the picture you share.'
    ], designFixes: [
        'Schools with the same number of picks didn\u2019t look equally big on All teams, because some logos are wide or thin. Now they do.'
    ] },
    { version: 'v0.3.342', date: '2027-01-01', changes: [
        'All your teams is now called All teams, in your list of leagues and on the page itself.',
        'On phones, the All teams page has no bar at the top, so there\u2019s more room. The arrow takes you back to where you were.',
        'All teams now shows the most common major among the gymnasts you drafted. It also says unique gymnasts instead of different gymnasts.'
    ] },
    { version: 'v0.3.341', date: '2027-01-01', changes: [
        'When a draft with aliases ends, the league host and everyone watching now find out who\u2019s who, one team at a time. Before, only players with a team got to see it.'
    ], fixes: [
        'League hosts without a team saw an empty draft board after a draft with aliases. Now every pick is there, with both names.',
        'On phones, the list of picks only showed gymnasts\u2019 real names after a draft with aliases. Now the alias is there too.'
    ] },
    { version: 'v0.3.340', date: '2027-01-01', changes: [
        'In leagues that spin for a gymnast in trades, you have to keep who you spin. You pick who you\u2019d drop first, and the spin makes the trade.',
        'If your league host says no to that trade, your team stays the same until your next spin. If she joins another team first, you can spin again.',
        'Those leagues can also replace an injured gymnast as soon as the draft is done, if the league allows injury trades.'
    ] },
    { version: 'v0.3.339', date: '2027-01-01', changes: [
        'New page: All your teams. It adds up every team you have: the schools and gymnasts you drafted most, your places, your best week and your top scorers. Open it from your list of leagues.',
        'Before Week 1 it shows where your teams stand going by last season\u2019s scores.',
        'You can share all your teams as a picture and choose what\u2019s in it. It can show a team name, but never a league name.'
    ] },
    { version: 'v0.3.338', date: '2027-01-01', changes: [
        'If every team in a league needs one of each kind of gymnast, the league\u2019s Discord post now says that trades follow that too. The pinned rules say it more clearly.'
    ] },
    { version: 'v0.3.337', date: '2027-01-01', changes: [
        'If you miss the projected score on Lineups, you can turn it on in the \u2022\u2022\u2022 menu. It stays off until you do.',
        'Share team stats is only in the More menu at the top now. It was in the \u2022\u2022\u2022 menu on Lineups too.'
    ] },
    { version: 'v0.3.336', date: '2027-01-01', fixes: [
        'Site admins who play in a league they don\u2019t host no longer see the host\u2019s settings on the Draft tab.'
    ] },
    { version: 'v0.3.335', date: '2027-01-01', changes: [
        'League hosts can choose who goes first in waivers each week: snake, rotating or reverse rank. It\u2019s in the create league form and in League settings.',
        'New leagues use snake, which starts in reverse draft order. If the draft is rotating, waivers rotate too. Leagues that already exist still go in reverse rank order, where last place goes first.'
    ] },
    { version: 'v0.3.334', date: '2027-01-01', changes: [
        'League hosts: the gear on the Trades page opens your league\u2019s trade settings.'
    ] },
    { version: 'v0.3.333', date: '2027-01-01', changes: [
        'The projected score is gone from Lineups.',
        'Lineups uses shorter names for some opponents, like Bama, tOSU and ASU.',
        'A perfect score shows as 10.00, without the extra zero.',
        'The yellow dots on the events in Lineups are gone. Injured gymnasts and bye weeks still have their icons.',
        'On phones, names on Lineups are a little bigger, scores a little smaller, and rows a little taller.',
        'On phones, the home or away icon on Lineups is now beside the opponent, so almost every name fits on one line.'
    ], designFixes: [
        'On phones, there\u2019s a clear gap between the events and the list of gymnasts on Lineups, also while you scroll. Their round corners ran into each other.',
        'The \u201cYour team is drafted\u201d card on Lineups is smaller, and its X is as big as on other cards.'
    ] },
    { version: 'v0.3.332', date: '2027-01-01', designFixes: [
        'On phones, there\u2019s less empty space under the menu on the Draft and Trades tabs.'
    ] },
    { version: 'v0.3.330', date: '2026-12-31', changes: [
        'In wheelie drafts, the Spin button is back in the middle of the wheel, on the left.',
        'On phones, the wheel is bigger and you can see it and the button without scrolling. The bar at the top of the site is hidden there. Tap your league\u2019s name to leave the draft room.'
    ] },
    { version: 'v0.3.329', date: '2026-12-31', fixes: [
        'In drafts with a lot of themes, you can now scroll to the end of the list. The bottom was cut off.'
    ] },
    { version: 'v0.3.328', date: '2026-12-31', changes: [
        'On phones, the draft room buttons are now in a \u2022\u2022\u2022 menu with labels, so it\u2019s harder to pause the draft or undo a pick by accident.',
        'If your sound is off, you\u2019ll see a crossed-out speaker next to that menu.'
    ], designFixes: [
        'A few draft room icons were thinner than the ones next to them.'
    ] },
    { version: 'v0.3.327', date: '2026-12-31', changes: [
        'If your league has injury trades or host-approved trades, you can ask to replace an injured gymnast as soon as the draft is done. Everything else still opens when Week 1 locks.',
        'After a draft on this site, rosters lock. Until Week 1 locks, only injured gymnasts can be replaced.'
    ] },
    { version: 'v0.3.325', date: '2026-12-31', changes: [
        'In leagues that drafted with a school wheel, nobody spins for trades anymore. A new gymnast has to come from the same school as the one she replaces, and if nobody from there is left, you can add anyone.',
        'League hosts whose league drafted somewhere else can choose this too, in League settings under Trades.'
    ] },
    { version: 'v0.3.324', date: '2026-12-31', changes: [
        'The pinned rules in every league\u2019s Discord channel are clearer. They link to your Trades page, and wheelie leagues where you spin for a gymnast get the steps for a trade.'
    ] },
    { version: 'v0.3.323', date: '2026-12-31', changes: [
        'Leagues where it\u2019s your turn in the draft have their own group at the top of your list of leagues.'
    ] },
    { version: 'v0.3.322', date: '2026-12-31', changes: [
        'Every page has less to download, because this list of updates now loads only when you open it.'
    ] },
    { version: 'v0.3.321', date: '2026-12-31', changes: [
        'In slow drafts, the bot\u2019s messages say which school each picked gymnast is from.'
    ] },
    { version: 'v0.3.320', date: '2026-12-31', changes: [
        'The switch that spins or picks for you now explains that it works as soon as your turn starts, not when your time runs out.',
        'The wheel no longer says where you let go and how far luck moved it.'
    ] },
    { version: 'v0.3.319', date: '2026-12-31', changes: [
        'New Injuries page: everyone who\u2019s injured, what it is, and when it was last reported. Find it at the bottom of any page.',
        'If an injury is wrong or out of date, select Report next to it to let the people who run the site know.'
    ] },
    { version: 'v0.3.318', date: '2026-12-31', fixes: [
        'A tab left open while the site was updated could show \u201cThis page didn\u2019t load\u201d. It now gets the new version by itself.'
    ] },
    { version: 'v0.3.317', date: '2026-12-31', changes: [
        'League hosts can mix types of gymnasts in the draft pool, like freshmen and sophomores, or 5th years and transfers. Open Who can be drafted, then Gymnasts, then Only certain gymnasts.',
        'Types, divisions, conferences and schools are picked in the same place now. Pick transfers and the SEC to draft only SEC transfers.'
    ] },
    { version: 'v0.3.316', date: '2026-12-31', changes: [
        'Leagues that are drafting right now come first in your list of leagues, under Draft in progress. They say when it\u2019s your turn.'
    ] },
    { version: 'v0.3.315', date: '2026-12-31', fixes: [
        'The list of what\u2019s new for league hosts now says that you can choose the time for each pick in a slow draft, and that a wheel can pick themes too.'
    ] },
    { version: 'v0.3.314', date: '2026-12-31', changes: [
        'League posts in #fantasy say how many players have joined, how long a live draft usually takes, and which week doesn\u2019t count.',
        'The pinned rules in your league\u2019s Discord channel say when lineups lock, who hosts, how gymnasts score and who gets the first trade.',
        'When the draft ends, the pinned rules drop the steps for drafting and keep what still matters for trades.'
    ] },
    { version: 'v0.3.313', date: '2026-12-31', changes: [
        'When you create a league, the name that\u2019s filled in now says what kind of draft it is, like \u201cThemed Wheelie\u201d. If another league has that name, it gets a number. Tap Another idea for more names, or type your own.'
    ] },
    { version: 'v0.3.312', date: '2026-12-31', changes: [
        'New kind of wheelie draft: spin for a theme on every turn, like seniors or transfers, then pick anyone who fits. Every team gets each theme once, in its own random order.',
        'League hosts choose it under \u201cHow do players pick?\u201d when creating a league, or in League settings until the draft starts. It works in live and slow drafts.',
        'Trades follow the themes too. When a gymnast leaves a team, her replacement has to fit the same theme.'
    ] },
    { version: 'v0.3.311', date: '2026-12-31', designFixes: [
        'At the top of League info, the league\u2019s icon lines up with its name, and no line starts with a dot.',
        'The links there to your league\u2019s channel and Google Sheet look like buttons now.'
    ] },
    { version: 'v0.3.310', date: '2026-12-31', fixes: [
        '\u201cLooking for players?\u201d no longer shows in a league for one player when its host isn\u2019t playing.'
    ] },
    { version: 'v0.3.309', date: '2026-12-31', fixes: [
        'If the draft order changes during a draft, the draft board on computers keeps every gymnast under the team that picked her.'
    ] },
    { version: 'v0.3.308', date: '2026-12-31', changes: [
        'In slow drafts with theme rounds, the Discord bot names a round\u2019s theme once, when the round starts. If it was spun on a wheel, the bot says who spun it.',
        'In wheelie leagues that spin for a gymnast, the bot\u2019s league post and rules also say who is left off the wheel.'
    ] },
    { version: 'v0.3.307', date: '2026-12-31', changes: [
        'When you create a league, all the questions about the draft are now together at the start: hard mode, pick order, themes, and whether you\u2019ve already drafted.',
        'Wheelie leagues are always Solo now, so when you create one, you only choose how many teams it has. Wheelie leagues that already have sides or partners stay the way they are.',
        'When you create a league, \u201cWhat kind of league is it?\u201d is now called \u201cHow do teams compete?\u201d.'
    ] },
    { version: 'v0.3.306', date: '2026-12-31', changes: [
        'When you create a league, spinning a wheel for each round\u2019s theme is now under \u201cHow do players pick?\u201d, with the other wheels.',
        '\u201cWho can be drafted?\u201d is sorted into three topics that fold: gymnasts, limits and a theme for each round. Each one shows your choice. League settings match.',
        'The two kinds of theme rounds have clearer names: \u201cYou pick a theme for each round\u201d and \u201cA wheel picks each round\u2019s theme\u201d.',
        'When a wheel picks the themes, each round starts with a different person, and that person spins the theme. The turn order is always rotating there, so everyone gets a turn.'
    ] },
    { version: 'v0.3.305', date: '2026-12-31', fixes: [
        'Opening a link just after an update could show an empty screen. Now the page reloads by itself, and if it still can\u2019t open, you get a message and a Refresh button.'
    ] },
    { version: 'v0.3.304', date: '2026-12-31', changes: [
        'League hosts can now get a spec link from the More menu, so other Gymcord members can watch their live or slow draft. It\u2019s there on every page of the league until the draft ends.',
        'Once your league is full, the invite link is called the league link, because nobody new can join with it. It\u2019s still the same link, and it still works for players already in the league.',
        'If someone opens the link of a full league, they now see that it\u2019s full on a page of its own, with a button to check again.'
    ] },
    { version: 'v0.3.303', date: '2026-12-31', changes: [
        'League hosts now see \u201cLooking for players?\u201d in every league that has room and isn\u2019t on Discord yet, also when the draft is somewhere else. Closing it in one league no longer hides it in the others.'
    ] },
    { version: 'v0.3.302', date: '2026-12-31', changes: [
        'Slow drafts wait until the league is full. If spots are still open at the start time, the draft starts 30 minutes after the last one is taken.',
        'League hosts can also skip the start time and choose \u201cWhen the league is full\u201d.',
        'New slow drafts give you up to 12 hours for each pick, unless the league host changes it. The site also says how fast picks have to go on average to finish on time.',
        'A league that doesn\u2019t fill up can still draft: the league host can start with the teams that are in.'
    ] },
    { version: 'v0.3.301', date: '2026-12-31', changes: [
        'When you pick a draft time, the calendar shows two weeks instead of a month, so the time is right under the days. Days you can\u2019t pick are gray.',
        'A new slow draft is set to start within two hours instead of the next day. League hosts can change the time.'
    ] },
    { version: 'v0.3.300', date: '2026-12-31', fixes: [
        'In slow wheelie drafts, you now see the wheel turn when someone else spins, up to 30 seconds later. Most of those spins didn\u2019t show.'
    ] },
    { version: 'v0.3.299', date: '2026-12-31', fixes: [
        'If a trade no longer fits your league\u2019s rules when waivers run, only that trade ends. It used to stop waivers for the whole league.'
    ] },
    { version: 'v0.3.298', date: '2026-12-31', fixes: [
        'Roster rules, like the lineup lock, now also count when a gymnast is added at the same moment a team drops her.'
    ] },
    { version: 'v0.3.297', date: '2026-12-30', changes: [
        'If your slow draft league has no Discord channel yet, the message about it now has the button to make one.'
    ], designFixes: [
        'When you set a draft time in a pop-up, the whole calendar shows. It used to be cut off after the first row.',
        'In the draft room, the open list of your leagues now sits on top of the page instead of partly behind the turn card.'
    ] },
    { version: 'v0.3.296', date: '2026-12-30', fixes: [
        'In wheelie drafts and theme rounds, the draft pool no longer goes back to Average on your turn. Your event and filters stay too, until you leave the draft page. Filters like class and conference are off while you pick from a spun school or a theme.',
        'The scores you pick for the draft pool and your draft list are still picked when you come back to the site on the same device.'
    ] },
    { version: 'v0.3.295', date: '2026-12-31', changes: [
        'League hosts can set the time for each pick in a slow draft, from 10 minutes to 12 hours. They can change it while the draft is running.',
        'Once a day, the bot says how many picks are left in a slow draft and how quickly they have to go.',
        'If a slow draft isn\u2019t done by the deadline, the site makes the rest of the picks from your draft lists.'
    ] },
    { version: 'v0.3.293', date: '2026-12-30', changes: [
        'In wheelie drafts, hold the button to spin and let go when you like. Your timing picks a spot, and then luck can move it.',
        'The schools or gymnasts on the wheel are shuffled at every spin. Refreshing the page doesn\u2019t get you a new order or a second spin.',
        'The wheel now has school logos and colors, and a little confetti when it lands. Tick \u201cLess motion\u201d under it to keep it still.'
    ] },
    { version: 'v0.3.292', date: '2026-12-30', changes: [
        'New wheelie leagues start with only Division I in the draft pool. League hosts can change that until the draft starts.',
        'When the wheel lands on a school, you can pick anyone left there, including gymnasts who are injured or sat out 2026.',
        'A wheel that picks gymnasts now leaves out injured gymnasts and anyone who sat out 2026. Healthy freshmen stay in, and league hosts can let the others in until the draft starts.',
        'The wheel turns more gently, and a wheel with lots of schools or gymnasts goes all the way around at least twice.',
        'Everyone in the draft room can now watch the wheel turn, whoever is spinning. So can people in spec mode.'
    ] },
    { version: 'v0.3.291', date: '2026-12-31', changes: [
        'In a leftover league, you can now paste the gymnasts you drafted on another site or in a spreadsheet. They\u2019re hidden from your own draft pool, and the site won\u2019t pick them for you. Tap \u201cHide gymnasts I drafted elsewhere\u201d on the Draft tab.'
    ] },
    { version: 'v0.3.290', date: '2026-12-30', changes: [
        'Download roster moved from the \u2022\u2022\u2022 menu on Lineups to the More menu, so you can use it from any page in your league, also after lineups lock.'
    ] },
    { version: 'v0.3.289', date: '2026-12-31', changes: [
        'League hosts get a list of what\u2019s new for them, once. Tap Show me, and the site takes you to it and points it out.'
    ] },
    { version: 'v0.3.288', date: '2026-12-30', changes: [
        'When someone joins your league, the bot waits until they\u2019ve named their team before it announces them in your league\u2019s Discord channel. The message now includes the team name. If they haven\u2019t picked one after 10 minutes, the bot says they joined without a name.'
    ] },
    { version: 'v0.3.287', date: '2026-12-31', changes: [
        'Wheelie trades. If your league drafted somewhere else, the league host can have teams spin a wheel for a school or a gymnast when they add someone. It\u2019s in League settings, under Trades.',
        'Leagues that drafted here with a wheel spin for new gymnasts too.',
        'Each team gets one spin per waiver run, and it\u2019s good for one gymnast. Only you can see what you spun.',
        'Leagues that drafted somewhere else can use aliases for trades instead. You add an alias (e.g. Pikachu), and find out which gymnast she is when the trade goes through.'
    ] },
    { version: 'v0.3.286', date: '2026-12-30', changes: [
        'New draft theme: every team has one of each. League hosts pick up to 8 kinds of gymnast, like a senior, a transfer and an all-arounder, and every team has to draft one of each, in any round.',
        'The live draft shows what you still need. If only a few transfers are left, they\u2019re saved for teams that don\u2019t have one. Waivers and trades have to leave you with one of each too.'
    ] },
    { version: 'v0.3.285', date: '2026-12-30', changes: [
        'New way to draft: theme rounds. Each round has its own theme, like Big Ten seniors, transfers or all-arounders, and everyone picks someone who fits. It works in live drafts, slow drafts and autodrafts.',
        'League hosts pick the themes and their order, or put them on a wheel. Then whoever is first in a round spins for its theme.',
        'In a wheelie draft, each round can have its own wheel: schools in one round, gymnasts in the next.',
        'Trades follow the themes too. When a gymnast leaves a team, her replacement has to fit the theme of the same round.'
    ] },
    { version: 'v0.3.284', date: '2026-12-30', changes: [
        'League hosts can now turn on aliases. Players draft names (e.g. Pokemon, ice skaters, female basketball players) and find out which gymnast each one is when the draft ends. Choose it under “Who can be drafted?”.',
        'League hosts with a team can use aliases too: the site matches them to gymnasts at random, so nobody knows who’s who.',
        'Trades in those leagues are a surprise as well. You find out who an alias is when the trade goes through.'
    ] },
    { version: 'v0.3.283', date: '2026-12-30', changes: [
        'New way to draft: wheelie drafts. On your turn, you spin a wheel for a school and pick someone from there, or you spin for your next gymnast. League hosts can choose it for a live or slow draft.',
        'The wheel only has gymnasts from your league\u2019s draft pool, so you can spin for just the Big Ten, just freshmen or a list of schools.',
        'In a slow wheelie draft, the bot\u2019s message on Discord says what each player spun. Practice drafts have the wheel too.'
    ] },
    { version: 'v0.3.282', date: '2026-12-30', changes: [
        'If a page doesn\u2019t load, the site now tells the site\u2019s owner which page and what went wrong, so it gets fixed sooner. It doesn\u2019t say who it happened to.'
    ] },
    { version: 'v0.3.281', date: '2026-12-30', changes: [
        'New for next season: a preseason injury draft. From December 15 until Week 1 locks, league hosts can let teams replace injured gymnasts from the draft pool. Hosts set it up on the Host tab in Trades, and get a note about it on Lineups if a team has someone out long term.',
        'Hosts pick short term injuries, long term injuries or both, and can add more gymnasts by name. The whole league sees who can be dropped.',
        'It works like the waiver wire: everyone makes a private trade list with backups, and the site runs them all at the time the host picked.'
    ] },
    { version: 'v0.3.280', date: '2026-12-30', changes: [
        'With spec mode, Gymcord members can watch a live or slow draft without being in the league. The league host creates a spec link on the Draft tab or in the draft room, and can turn it off anytime.',
        'Watchers see the draft board, the draft pool and how every team is filling up. They can\u2019t pick, and they never see anyone\u2019s draft list.',
        'The league host\u2019s \u201cShare link\u201d button on the Draft tab is now called \u201cInvite link\u201d, so it isn\u2019t mixed up with the spec link.'
    ] },
    { version: 'v0.3.279', date: '2026-12-30', changes: [
        'If scores are late or one is missing, they can now be typed in by hand, from 5 minutes before the meet. Once Road to Nationals has a different score, that one counts.'
    ] },
    { version: 'v0.3.278', date: '2026-12-29', changes: [
        'Lineups can show more about each gymnast. In the score menu, tap More to pick Level 10 high for freshmen, hit rate, meets competed, 9.95+ scores, 9.9+ scores or rank on team.',
        'Hit rates, counts and ranks can\u2019t be added up like scores, so with one picked, Select top and your projected total use averages. They do the same for Level 10 highs, unless your league drafts only freshmen.',
        'Most recent and Last 3 meets moved under More.'
    ] },
    { version: 'v0.3.277', date: '2026-12-29', changes: [
        'You can download your roster as a spreadsheet with your gymnasts\u2019 names and schools. On Lineups, open the \u2022\u2022\u2022 menu and tap Download roster.'
    ] },
    { version: 'v0.3.275', date: '2026-12-29', changes: [
        'Pick a stat for your draft list, and the bottom of your Draft tab now tells you what it means. The FAQ explains all 12.'
    ] },
    { version: 'v0.3.274', date: '2026-12-29', changes: [
        'When you create a league, its name and theme are now filled in from the rules you picked, like \u201cMorgan\u2019s SEC League\u201d. You can change both.',
        '\u201cDescribe your league\u201d is now \u201cYour pitch\u201d, with an example of what to write. The form only asks for it if you still need players.'
    ] },
    { version: 'v0.3.273', date: '2026-12-29', changes: [
        'When you create a league, the waivers page is now called \u201cHow do waiver wire trades work?\u201d'
    ], designFixes: [
        'The checkboxes in the create league form, like Hard mode, sat too high beside their words, and the outline around the one you tapped was cut off.'
    ] },
    { version: 'v0.3.272', date: '2026-12-29', changes: [
        'When you pick gymnasts in a draft or for your draft list, Sort by has three new choices: Best 3 total, Best 2 total and Highest single event. They go by a gymnast\u2019s best event averages, so you can find great gymnasts who don\u2019t compete all four events.'
    ] },
    { version: 'v0.3.271', date: '2026-12-29', changes: [
        'Your draft list can show more numbers. Open the score menu beside its search box and tap More for most recent, last 3 meets, hit rate, meets competed, 9.95+ scores, 9.9+ scores and rank on team. Your list stays in the order you put it in.'
    ] },
    { version: 'v0.3.270', date: '2026-12-29', changes: [
        'Before an autodraft, your Draft tab now suggests how many gymnasts to put on your list. The number depends on how many teams are in your league and how many gymnasts each one drafts. The note goes away once your list is long enough.'
    ] },
    { version: 'v0.3.269', date: '2026-12-29', changes: [
        'Waiver wire trades are quicker to set up. Pick everyone you want and everyone you\u2019d drop, and the site lists every trade that could happen. Then put them in the order you want and remove any you don\u2019t.',
        'Your trade list no longer stops at 15. To move a trade a long way, tap its number and type a new one.',
        'Waiver claims are now called trades, and the ones you\u2019re waiting on are your trade list.',
        'Recent results on Trades show one line for each gymnast you wanted.',
        'Trade lists and trade requests show the injury icon beside a gymnast who\u2019s hurt.'
    ] },
    { version: 'v0.3.268', date: '2026-12-29', fixes: [
        'Solo leagues can be set to 1 team, so you can play by yourself. The lowest you could pick was 2.'
    ] },
    { version: 'v0.3.265', date: '2026-12-29', changes: [
        'From Monday until lineups lock on Friday, Lineups shows how your team scored last week and where you placed. Tap the share button to get a picture of it for Discord. Scores of 9.9 and up are light green in the picture, which now shows your MVP of the Week, your top freshman, and your lineup accuracy: how many of your roster\u2019s best scores you put up and counted.'
    ], fixes: [
        'The picture of your week said \u201cScore so far\u201d until Friday, even after the last meet. Now it says \u201cWeek score\u201d once every meet that week is over and its scores are in.'
    ] },
    { version: 'v0.3.263', date: '2026-12-29', changes: [
        'In Duel leagues with trades, partners can swap one gymnast for another, once a week, after Week 1 locks. Ask on the Partner tab in Trades. You both have to say yes. League hosts can turn this off in League settings, under Trades.'
    ] },
    { version: 'v0.3.262', date: '2026-12-28', changes: [
        'In every league, the first week is practice and each team\u2019s lowest week is dropped. League hosts can no longer turn this off.'
    ] },
    { version: 'v0.3.261', date: '2026-12-28', changes: [
        'League hosts now have an \u201cEdit league settings\u201d button at the top of League info.'
    ], fixes: [
        'If you closed \u201cLooking for players?\u201d in one league, it came back in your other leagues. Now closing it once closes it for good.'
    ] },
    { version: 'v0.3.260', date: '2026-12-28', changes: [
        'Best events is back on Gymnast stats. It adds up a gymnast\u2019s best 3, best 2 or best 1 event averages. On the All tab, pick it under Change view, or in the menu above the table on phones.',
        'Gymnast stats has a hit rate, which shows how steady a gymnast is. A score is a hit if it\u2019s no more than 0.15 below her own median on that event. She needs 5 scores on an event to get one.',
        'Gymnast stats has the average of the last 3 meets, like Lineups.',
        'Change view has a Reset to default button that puts the table back to how it started. You can undo it if you change your mind.',
        'Not sure what a stat is? Tap What these mean under Change view, or the i beside the title.',
        'School rank and Team rank are now both called Rank on team.'
    ] },
    { version: 'v0.3.259', date: '2026-12-28', changes: [
        'On Lineups, your projected total now goes by the score you pick in the menu, like Average, Season high or Last 3 meets.',
        'The \u201cYour team is drafted\u201d card no longer counts how many of your top picks you got.'
    ] },
    { version: 'v0.3.258', date: '2026-12-28', changes: [
        'Creating a league now asks one thing on each page, starting with how you\u2019ll draft. The last page shows all your answers, and Edit takes you to the one you want to change.',
        'If you still need players, the form writes your Discord post from your answers. You see it before it goes up, and your league is created and posted in one go.',
        'Discord posts now start with the type of draft, like [Autodraft], and say where the draft, the chat and the league happen. The description is optional.',
        'If you draft in a Google Sheet, you can add its link. Only people in your league see it, on League info and in your Discord channel.',
        'You can get a private Discord channel for any league, also without a post.'
    ] },
    { version: 'v0.3.257', date: '2026-12-28', changes: [
        'To play Week 1, finish your league\u2019s draft by noon Eastern on Thursday, January 7. A message now tells everyone once, in their own time zone, and can add it to your calendar.'
    ] },
    { version: 'v0.3.256', date: '2026-12-28', changes: [
        'If you have two picks in a row in a slow draft, the bot waits until you\u2019ve made both. Then it posts them together and tags the next person.',
        'When you create a league, Autodraft now comes first and is already picked. Live draft, Slow draft and drafting on your own come after it.',
        'On phones, the choices in the create league form use the whole width, so they take less scrolling.'
    ], fixes: [
        'If someone picked in the first minute of a slow draft, the bot didn\u2019t say who they picked. Now it does.'
    ] },
    { version: 'v0.3.255', date: '2026-12-28', changes: [
        'In a slow draft, the bot now posts on Discord right after each pick. Before, it could take up to a minute.',
        'The clock in a slow draft now shows the hours, minutes and seconds left for each pick.'
    ] },
    { version: 'v0.3.254', date: '2026-12-28', designFixes: [
        'On phones, names on Gymnast stats were split in the middle of a word. Now each name is on its own line, with the scores under it.',
        'The hint in the Gymnast stats search box was cut off on phones.'
    ] },
    { version: 'v0.3.253', date: '2026-12-28', designFixes: [
        'Boxes like \u201cYou\u2019re hosting, not playing\u201d and \u201cNo team yet\u201d had too much empty space in them. Everything on the Draft tab is closer together too.'
    ] },
    { version: 'v0.3.252', date: '2026-12-28', changes: [
        'When your league\u2019s live draft is on, the Draft tab opens the draft room right away.'
    ], fixes: [
        'You can leave the draft room during a live draft. Back and the league name at the top used to bring you right back in.'
    ] },
    { version: 'v0.3.251', date: '2026-12-28', changes: [
        'League hosts can now make a leftover league, where you can only draft or add gymnasts who aren\u2019t on any of your other teams.'
    ] },
    { version: 'v0.3.250', date: '2026-12-28', changes: [
        'You can now play in a league by yourself. If nobody else has joined your league, you can start the live draft alone and set lineups every week as usual. This works in the Solo format, because Versus and Duel need at least two players.'
    ], fixes: [
        'If you were the only one in a league when it drafted on this site, it stayed under \u201cNeeds players\u201d in your league list until Week 1 locked. Now it moves to \u201cDrafted\u201d right after the draft.'
    ] },
    { version: 'v0.3.249', date: '2026-12-28', changes: [
        'New kind of draft: Slow draft. Take longer per turn, with up to 12 hours per pick. The Discord bot mentions you when it\u2019s your turn. If you miss it, the site picks from your draft list.',
        'The site works out how long each pick gets, so the draft ends before Week 1.'
    ] },
    { version: 'v0.3.248', date: '2026-12-28', changes: [
        'League hosts can now change how many teams can join, in League settings under Basics. If your league is posted on Discord, the post updates too.',
        'When you create a league, you now choose how many teams can join.'
    ], fixes: [
        'Changing League settings from the Draft tab now updates your Discord post right away.'
    ] },
    { version: 'v0.3.247', date: '2026-12-27', designFixes: [
        'On League info, the gap under the league name is now the same as the gaps between the cards below it.',
        'Delete league sits closer to the text above it on the \u201cLooking for players?\u201d card.'
    ] },
    { version: 'v0.3.246', date: '2026-12-27', designFixes: [
        'The white outline around school logos is now the same width on every side.'
    ] },
    { version: 'v0.3.245', date: '2026-12-27', changes: [
        'An invite link now shows the league\u2019s rules before you join: how many gymnasts you draft, how many go up, how many scores count, the type of draft and the rest. Once you\u2019ve scrolled through them, Join league saves your spot right away. You can name your team then, or later.'
    ] },
    { version: 'v0.3.244', date: '2026-12-27', changes: [
        'Scoring potential can go by median too, in a live draft, on your roster and in the picture you share.'
    ] },
    { version: 'v0.3.243', date: '2026-12-27', changes: [
        'In a live draft, the line about the latest pick is now a sentence, like \u201cYou just picked Ada Dale\u201d.'
    ] },
    { version: 'v0.3.242', date: '2026-12-27', fixes: [
        'The live draft\u2019s easter egg no longer makes a mistake it could make late in a draft.'
    ] },
    { version: 'v0.3.241', date: '2026-12-27', changes: [
        'On your draft list and in the draft pool, scores of 9.9 and up are light green, like on Gymnast stats. Season highs turn green from 9.95.'
    ] },
    { version: 'v0.3.240', date: '2026-12-27', changes: [
        'On your draft list, a menu beside the search picks which scores show, like averages, NQS or season highs. It replaces the filters there. The filters for finding gymnasts to add are still in the draft pool.'
    ], fixes: [
        'In a live draft on a computer, your draft list no longer scrolls away while you drag someone near the top of it.'
    ] },
    { version: 'v0.3.238', date: '2026-12-27', changes: [
        'In a live draft, the top bar is yellow when you\u2019re up next. It still turns green when it\u2019s your pick.'
    ] },
    { version: 'v0.3.237', date: '2026-12-27', changes: [
        'League hosts hear a ding when the countdown to their live draft ends, if the Draft tab is open. Drafts still wait for the host to start them.'
    ] },
    { version: 'v0.3.236', date: '2026-12-27', changes: [
        'The dots to drag gymnasts are always on your draft list, even when you search or filter it.',
        'Picking another score for your draft list only changes the numbers, never your order. That\u2019s now true in the live draft and in Add gymnasts too.'
    ], fixes: [
        'In a live draft on a computer, you can always turn off a filter on your draft list, even once the list gets short.'
    ] },
    { version: 'v0.3.235', date: '2026-12-27', changes: [
        'Leagues you host that nobody else has joined yet are under \u201cNeeds players\u201d in your league list.',
        'While you\u2019re the only one in a league, you can delete it from the \u201cLooking for players?\u201d card.'
    ] },
    { version: 'v0.3.234', date: '2026-12-27', changes: [
        'On a computer, the top bar and every league page now line up at one width, so nothing spreads out on a big monitor.',
        'More of your roster fits on Lineups on a computer. The lock time or the week\u2019s total moved up beside the menu.',
        'On Lineups, the list of what the marks mean only shows the marks you can see.'
    ], designFixes: [
        'In a small computer window, Projected no longer runs into the Vault column, and your league\u2019s name has room at the top.'
    ], fixes: [
        'On a computer, clicking the arrow beside the week again and again no longer stops partway.'
    ] },
    { version: 'v0.3.233', date: '2026-12-27', changes: [
        'In a live draft on a computer, your draft list shows each gymnast\u2019s score on every event.',
        'There\u2019s an easter egg in the live draft. It only shows on a computer, and not in hard mode.'
    ] },
    { version: 'v0.3.232', date: '2026-12-27', changes: [
        'Pop-ups ease in instead of appearing all at once.',
        'On Lineups, a check draws itself when you put someone up, and the count pulses when an event fills up.',
        'The first time you look at the Leaderboard after a week\u2019s scores are in, teams glide from last week\u2019s places to their new ones.',
        'In a live draft, a gymnast you just drafted slides into place.',
        'When you open a gymnast\u2019s stats, the score trend lines draw in from left to right.',
        'If your phone or computer is set to reduce motion, none of this moves.'
    ] },
    { version: 'v0.3.231', date: '2026-12-27', fixes: [
        'Links at the bottom of the page open the new page at the top, not partway down.'
    ] },
    { version: 'v0.3.230', date: '2026-12-27', changes: [
        'On the Draft tab, Clear list is now at the top of your draft list, and long lists have a Show all button at the bottom.',
        'For league hosts, Run draft now is a small link until 10 minutes before an autodraft, so it\u2019s harder to tap by accident.'
    ], designFixes: [
        'The Draft tab no longer has extra space above the Looking for players card.'
    ] },
    { version: 'v0.3.229', date: '2026-12-27', fixes: [
        'Filtering your draft list to one event on the Add gymnasts screen shows each gymnast\u2019s score on that event. The score was missing.',
        'Sorting your draft list there by Level 10 high shows the high beside its label.'
    ] },
    { version: 'v0.3.228', date: '2026-12-26', changes: [
        'When you create a league, the scoring setups are now Standard (10 up), Calm (12 up) and Florida (now 15 up). All three have 20 gymnasts per team and count the best 5, and you can still set your own numbers. Leagues that already exist keep theirs.'
    ], designFixes: [
        'Your own scoring numbers no longer show twice when you\u2019re changing them.'
    ] },
    { version: 'v0.3.227', date: '2026-12-26', changes: [
        'You can add your draft to your Google, Apple or Outlook calendar from the More menu. For a live draft, the time it blocks off depends on the number of teams, roster size and time per pick.',
        'The Draft tab says more clearly who you get without a draft list: a competitive and healthy gymnast who hasn\u2019t been taken. How the site picks hasn\u2019t changed.'
    ] },
    { version: 'v0.3.226', date: '2026-12-26', changes: [
        'If a junior, senior or 5th year didn\u2019t compete in 2026, tap the name to see the 2025 scores. They\u2019re only there to look at, and aren\u2019t used for draft lists or scoring potential.'
    ], designFixes: [
        'On phones, the season menu is no longer cut off when you open a gymnast from Gymnast stats.'
    ] },
    { version: 'v0.3.225', date: '2026-12-26', changes: [
        'On the Gymcord list, the all-arounders at the top now need an NQS on all four events. The ones without it moved down, next to gymnasts with the same number of high-scoring events. Draft lists you already saved stay as they are.'
    ], fixes: [
        'JJ Coleman and Gabriella Van Frayen are on the Gymcord list now. They were left out because their 2026 scores were missing.'
    ] },
    { version: 'v0.3.224', date: '2026-12-26', changes: [
        'The filter button on the Draft tab now changes which scores your draft list shows, like NQS or season high, and your list stays in your order. It used to sort the list.',
        'The first time you add gymnasts to your draft list, a tip shows you how to reorder it and change the scores.'
    ], fixes: [
        'Filtering your draft list to one event on the Draft tab shows each gymnast\u2019s score on that event. The score was missing.'
    ] },
    { version: 'v0.3.223', date: '2026-12-26', changes: [
        'Four new team colors: lime, seafoam, plum and deep pink. Tap More under Team colors to find them.'
    ] },
    { version: 'v0.3.222', date: '2026-12-26', changes: [
        'If a league posted on Discord still has open spots 10 minutes before its draft, the bot says so in #fantasy, with a button to join.'
    ] },
    { version: 'v0.3.220', date: '2026-12-26', changes: [
        'After you create your first league, a tip shows you where League settings is.',
        'After your first draft, a tip shows you how to share a picture of your team on Discord.'
    ], fixes: [
        'A league you just created says Preseason at the top right away, not Week 1.'
    ] },
    { version: 'v0.3.218', date: '2026-12-26', changes: [
        'Light pink is a new team color. Tap More under Team colors to find it.'
    ] },
    { version: 'v0.3.216', date: '2026-12-26', changes: [
        'Leagues with an autodraft now get a reminder in their Discord channel too. It comes a day before, and links to your draft list.',
        'When a league posted on Discord fills up, the bot takes the post down and tells the league host in the league\u2019s channel.'
    ] },
    { version: 'v0.3.215', date: '2026-12-26', changes: [
        'In your list of leagues, the ones that haven\u2019t had their autodraft or live draft yet are in their own group, above the leagues that have. It\u2019s called Draft upcoming, and shows the date and time of each draft.'
    ] },
    { version: 'v0.3.214', date: '2026-12-26', changes: [
        'If your league has its own Discord channel, the bot now posts a reminder there before the live draft, with a link to your draft list. It posts 1 hour before, or 10 minutes before if the league was announced that same day.'
    ] },
    { version: 'v0.3.213', date: '2026-12-26', changes: [
        'The More menu has a new order. League settings is under a line at the bottom, because only hosts see it.',
        '\u201cShare your team\u201d is now \u201cShare team stats\u201d, and Team settings has a gear, like League settings.',
        'Autopick and \u201cOnly my team\u201d are on/off switches, because they change right away.',
        'Yes or no questions, when you create a league or post it on Discord, are one box to tick.',
        'In the gymnast filters, Event, Season and School rank are one bar, because they take one pick. Round buttons, like Class, take several.'
    ], designFixes: [
        '\u201cNo trades\u201d had a round tick beside two square ones when you create a league.',
        'The radio button you pick is filled in, and the empty ones are easier to see in light mode.',
        'Change view shows round buttons when only one stat fits.'
    ] },
    { version: 'v0.3.212', date: '2026-12-25', changes: [
        'In a live draft with one gymnast per school, your draft list hides everyone from schools you already have. If your pick is undone, they come back in the same spots.'
    ] },
    { version: 'v0.3.211', date: '2026-12-25', changes: [
        'When you create a league with a live draft, you can pick how long each player gets for a pick. It starts at 1 minute, and you can still change it on the Draft tab.'
    ] },
    { version: 'v0.3.210', date: '2026-12-25', changes: [
        'League hosts can limit the draft to the schools they pick. Open Who can be drafted, then Only some schools. Divisions, conferences and schools each have their own tab.',
        'Limit who can be drafted is now called Who can be drafted. It’s a line that opens and shows the current choice. Freshmen only and one gymnast per school can’t be picked together any more.'
    ] },
    { version: 'v0.3.209', date: '2026-12-25', fixes: [
        'Refreshing the page just as something opens on top of it could make the site jump back and forth between two pages. It stays put now.'
    ] },
    { version: 'v0.3.208', date: '2026-12-25', changes: [
        'On Gymnast stats, you can paste a list of gymnasts to see only them. Tap the three dots, then Paste a list.',
        'To hide gymnasts who are already taken, tap Paste a list, then Hide these.'
    ] },
    { version: 'v0.3.207', date: '2026-12-25', fixes: [
        'The countdown to an autodraft no longer runs too fast while the page is open. The \u201cin 10 minutes\u201d on an invite link had the same problem.',
        'If your league host moves an autodraft, an open Draft tab shows the new time within a minute.',
        'Countdowns are right again as soon as you come back to the tab, and when your phone\u2019s clock is a little off.'
    ] },
    { version: 'v0.3.206', date: '2026-12-25', changes: [
        'Site admins who play in a league no longer get the Host tab in Trades there. Only the league host can move gymnasts on other teams.'
    ] },
    { version: 'v0.3.205', date: '2026-12-25', changes: [
        'In Duel leagues, the Leaderboard shows the pairs before Week 1 too.',
        'Before Week 1, the example on Analytics matches your league: your pair in Duel, your side in Versus.'
    ] },
    { version: 'v0.3.204', date: '2026-12-25', changes: [
        'In Duel and Versus leagues, you can close the card about your partner or side on the Draft tab once it\u2019s settled. It stays closed on all your devices.'
    ], designFixes: [
        'The X on the \u201cLooking for players?\u201d card is lighter.'
    ] },
    { version: 'v0.3.203', date: '2026-12-25', designFixes: [
        'On small phones, scores in Add gymnasts stay under their own event when a gymnast skips one.',
        'On computers, scores line up with VT, UB, BB and FX in short windows too.'
    ] },
    { version: 'v0.3.202', date: '2026-12-25', fixes: [
        'The Back button on your phone or browser closes what\u2019s open on top of the page, like a gymnast\u2019s stats on Lineups, and leaves you where you were. Before, it took you to the previous page.'
    ] },
    { version: 'v0.3.201', date: '2026-12-25', changes: [
        'Put your gymnasts in your own order on Lineups: pick My order from the menu that starts on Average. It\u2019s used for every event and week.'
    ] },
    { version: 'v0.3.200', date: '2026-12-25', designFixes: [
        'In the gymnast filters, the Class, Division and Event buttons are circles on every screen.',
        'The sort you picked lines up with the words Sort by.'
    ] },
    { version: 'v0.3.199', date: '2026-12-25', changes: [
        'When a live draft ends, you can change your picture before you share it. Show your team by event or as a roster, pick which scores to use, and choose what to include.'
    ] },
    { version: 'v0.3.198', date: '2026-12-25', changes: [
        'Two new loading messages, both about recruiting news.'
    ] },
    { version: 'v0.3.197', date: '2026-12-25', fixes: [
        'Drafts could stall when a league limits its draft pool and players have long draft lists. They finish in a few seconds now, and everyone still gets the same gymnasts.'
    ] },
    { version: 'v0.3.196', date: '2026-12-25', changes: [
        'Live draft: hosts can\u2019t pick for another player anymore. If someone\u2019s time runs out, the site picks from their draft list.'
    ], designFixes: [
        'Every page and pop-up was checked at the size of a smaller Android phone, and what didn\u2019t fit was fixed.',
        'Live draft on a phone: on your turn, the Draft button no longer covers the floor score in your draft list, and VT, UB, BB and FX sit right over their scores.',
        'Live draft on a phone: long school names no longer break in the middle of a word in the Draft pool. The logo shows the school.',
        'Trades on a phone: dates in History stay on one line, and a claim\u2019s buttons fit on one line.',
        'The home, away, injury and draft list icons stay right after a long name instead of floating beside it.',
        'Pop-ups on a phone: messages no longer cover the buttons at the bottom.',
        'Footer on a phone: every link fits on one line.'
    ] },
    { version: 'v0.3.195', date: '2026-12-25', designFixes: [
        'On phones, the menu for average, NQS or season high on the draft board and the finished draft stays on one line, beside the title.',
        'The list of picks on phones has more room for team names.'
    ] },
    { version: 'v0.3.194', date: '2026-12-25', changes: [
        'League hosts can paste their own list of gymnasts, and only those can be drafted. It\u2019s under Limit who can be drafted, when you start a league or in League settings.',
        'Players can see who\u2019s on the list on League info, and before they join.',
        'When you paste names from a spreadsheet, the other columns are left out, and first and last names in separate columns go together.'
    ] },
    { version: 'v0.3.193', date: '2026-12-25', changes: [
        'A league\u2019s draft pool can be a list of gymnasts. Its draft list, waivers and trades show only those.'
    ] },
    { version: 'v0.3.192', date: '2026-12-25', designFixes: [
        'When you add gymnasts to your draft list, the button at the bottom says Done with draft list, so it\u2019s clear it closes the list and doesn\u2019t add anyone.'
    ] },
    { version: 'v0.3.191', date: '2026-12-25', designFixes: [
        'Toggles like Random or Set it myself no longer have an empty stretch on the right. On phones the options share the full width.',
        'On phones, the filter in Trades History no longer runs off the edge, and menus in the draft rules and league settings are as wide as the toggles.'
    ] },
    { version: 'v0.3.190', date: '2026-12-25', changes: [
        'League hosts can now post to Discord 5 times in any 24 hours, up from 3. If you reach the limit, the site tells you how long to wait.'
    ] },
    { version: 'v0.3.189', date: '2026-12-25', designFixes: [
        'In a live draft, the menu for average, NQS or season high stays beside the scoring potential, also on narrow screens.',
        'In a live draft on a phone, a long team name no longer pushes the team menu off the screen.',
        'The scroll bar beside your team and draft list in a live draft is thinner and no longer covers the round corners.'
    ] },
    { version: 'v0.3.188', date: '2026-12-25', fixes: [
        'On phones, scrolling with your thumb on the dots moved a gymnast by accident. Now a swipe there scrolls. To move someone, rest your finger on their dots for a moment, then drag.'
    ] },
    { version: 'v0.3.187', date: '2026-12-25', designFixes: [
        'On phones, the bar that says where a gymnast went on your draft list is tidy: her name on top, then her spot and Undo side by side.',
        'On the Draft tab, Start draft and Share link each fit on one line on phones.',
        'On phones, scores on your draft list no longer run into the school logo.'
    ] },
    { version: 'v0.3.186', date: '2026-12-25', fixes: [
        'The guide to live drafts no longer opens on top of a league you just created. It waits until you\u2019re on the Draft tab.'
    ] },
    { version: 'v0.3.185', date: '2026-12-25', fixes: [
        'League icons now keep both colors you pick, like purple and gold. The icon only turns black or white when it would disappear, like navy on black.'
    ] },
    { version: 'v0.3.184', date: '2026-12-25', changes: [
        'Gymnast stats has Change view: tick what you want to see, and the table changes as you go. Your picks are still there next time.',
        'On a computer, up to four stats fit side by side for every event. Tap Reset view to go back to how it started.',
        'Green now marks a score of 9.9 or higher, or 9.95 for a season high. Competing in every meet is green too.',
        'Search for two names with a comma, like Chio, Blakely, to see them side by side.',
        'Tap the i beside the title to see what each stat means.'
    ], designFixes: [
        'The headings on Gymnast stats stay in view while you scroll.',
        'The two Hide injured switches now say that on means hidden.'
    ] },
    { version: 'v0.3.183', date: '2026-12-25', changes: [
        'The gymnast filters have a page for schools and conferences. You can search it and pick as many as you like.',
        'Pick the SEC and Utah, and you see both. Before, a conference hid every school outside it.',
        'Everywhere you pick a conference, SEC, Big Ten, Big 12 and ACC come first. The rest are below a line, A to Z.'
    ], fixes: [
        'On phones, the list of schools scrolls without moving or reloading the page behind it.',
        'In a live draft on a phone, the question \u201cPause the draft?\u201d no longer goes away when a pick comes in.'
    ] },
    { version: 'v0.3.182', date: '2026-12-25', changes: [
        'If Discord won\u2019t let you log in, tap Trouble logging in? under the button. It shows how to verify your Discord email.'
    ] },
    { version: 'v0.3.181', date: '2026-12-25', designFixes: [
        'In the pop-up about a gymnast, an injury is now a quiet line under her school, in place of the big colored banner.'
    ] },
    { version: 'v0.3.180', date: '2026-12-24', changes: [
        'On pages outside a league, like Gymnast stats, the Gymcord logo is at the top instead of \u201cSelect a league\u201d. Tap it to see your leagues.'
    ] },
    { version: 'v0.3.179', date: '2026-12-24', fixes: [
        'A new league name, icon, team name or team colors show everywhere as soon as you save.',
        'A league you leave or delete goes off your list right away.',
        'If leaving a league doesn\u2019t work, the site tells you why.'
    ], designFixes: [
        'If your league settings can\u2019t be saved, the reason is no longer hidden below the icons on phones.',
        'Buttons like Leave league no longer turn green when you point at them.'
    ] },
    { version: 'v0.3.178', date: '2026-12-25', changes: [
        'Gymnast stats has a More stats button. Turn on what you want to see: Improving, School rank, elite, home state or country, the school she transferred from, or her major.',
        'What you turn on there also shows up in the filters.',
        'On computers, the trend line on each event says Improving or Steady when she is.',
        'School rank shows where she stands on each event at her school. Six compete in a lineup, so #1 to #6 are green.',
        'On phones, the filters on Gymnast stats fill the screen.'
    ], designFixes: [
        'The information symbol on Gymnast stats lines up with the title.',
        'On computers, a line separates the two stats you compare.'
    ] },
    { version: 'v0.3.176', date: '2026-12-24', changes: [
        'The site\u2019s owner can now delete any league, like a leftover test league. Hosts can still delete their own.'
    ] },
    { version: 'v0.3.175', date: '2026-12-24', changes: [
        'The pop-up about a gymnast has icons beside her name for her transfers, her home state or country, her major, and if she\u2019s competed elite. Point at one, or tap it on your phone, to read it.',
        'Class years there are short: FR, SO, JR, SR and 5th.',
        'The season over her numbers is a drop-down, with 2027 ready for when scores come in.'
    ], designFixes: [
        'The name of the final month under a gymnast\u2019s trend chart is no longer cut off.',
        'The injury tag comes right under her name, and is only as wide as its words.',
        'The X in that pop-up has a thinner line, like its icons.'
    ] },
    { version: 'v0.3.174', date: '2026-12-24', changes: [
        'Paste a list now opens a box that\u2019s only for pasting, with one button that adds everyone. You only see a second step if a name needs a closer look.'
    ], fixes: [
        'A list you pasted was lost if you tapped Done before adding it. Done is gone from that step, and closing it asks first.',
        'In a live draft, names you pasted stay in the box when you switch tabs.'
    ] },
    { version: 'v0.3.173', date: '2026-12-24', changes: [
        'While you set a lineup, you see its projected total, and how much each change adds or takes away. It\u2019s a guess from averages, and the information symbol beside it says how it\u2019s worked out.'
    ] },
    { version: 'v0.3.172', date: '2026-12-24', changes: [
        'The draft board shows every team\u2019s scoring potential, during a live draft and after it. In hard mode it stays hidden until the draft ends.',
        'Draft results has the draft board too, also for autodrafts. On phones you get every team\u2019s scoring potential above the picks.'
    ] },
    { version: 'v0.3.170', date: '2026-12-24', changes: [
        'Eleven new loading messages, straight from the Discord. See if you can catch them all.'
    ] },
    { version: 'v0.3.169', date: '2026-12-24', changes: [
        'In freshman-only leagues, scoring potential now goes by Level 10 highs, because freshmen don\u2019t have college scores yet. It works in the live draft, on the finished draft page, on Your roster and in the Share your team picture.',
        'Share your team can show your whole roster with school logos again. Tap Roster under the picture.',
        'In every other league, Share your team can add your freshmen\u2019s Level 10 highs to your scoring potential. Turn on Count freshmen\u2019s Level 10 highs under the picture.'
    ], designFixes: [
        'In a live draft, the Team tab no longer shows how many you have on each event twice.'
    ] },
    { version: 'v0.3.168', date: '2026-12-24', changes: [
        'League hosts can share a link to the draft from the Draft tab. New players join the league first, and everyone lands on its Draft tab.'
    ], fixes: [
        'The invite link works for players already in a league that\u2019s full.',
        'Joining a league while it\u2019s drafting now tells you to try again after the draft.'
    ] },
    { version: 'v0.3.167', date: '2026-12-24', changes: [
        'The league menu no longer has a Join a league button. To join another league, open the invite link from its host. If you only have a code, enter it from the FAQ.'
    ] },
    { version: 'v0.3.166', date: '2026-12-24', changes: [
        'A league you just created or joined now goes to the top of your league list. If you put your leagues in your own order, the rest stay where you put them.'
    ] },
    { version: 'v0.3.165', date: '2026-12-24', changes: [
        'New page for anyone thinking about hosting a league. It’s linked from the front page, the FAQ and Why Gymcord Fantasy?',
        'The button on that page opens the Create a league form, with the name you tried out filled in.'
    ] },
    { version: 'v0.3.164', date: '2026-12-24', changes: [
        'Gymnast stats are now only for members of the Gymcord Discord. Log in to see them.'
    ] },
    { version: 'v0.3.163', date: '2026-12-24', changes: [
        'Gymnast stats has a new look. Pick a stat from the menu to see it on every event, or pick an event to compare its stats side by side.',
        'New stats: 9.9+ and 9.95+ scores, rank, the percentage of meets she competed in, and her median. On a computer, one event also shows her season as a line.',
        'The best scores have a hint of green.',
        'Tap the i next to the title to see where the data comes from. A lot of it is put together by Gymcord members.',
        'The filters have the season, ready for when 2027 scores come in.',
        'Classes are written FR, SO, JR, SR and 5th.',
        'The spreadsheet has every score stat, for every event.'
    ] },
    { version: 'v0.3.159', date: '2026-12-24', changes: [
        'League hosts can limit the draft to divisions, like Division I only, and pick as many divisions and conferences as they want.',
        'Draft limits can be combined, like SEC and Big Ten freshmen with one gymnast per school. It tells you right away if there are enough gymnasts for your teams.'
    ] },
    { version: 'v0.3.158', date: '2026-12-24', changes: [
        'League hosts can cancel a live draft that has started. Pause it first, then tap Cancel draft. All the picks are thrown out, draft lists and the draft order stay, and everyone sees who canceled.',
        'Old picks from a canceled draft are in League History on the Trades tab.'
    ], fixes: [
        'Changing your draft list during a live draft no longer takes drafted gymnasts off your saved list, so your list is whole again if a pick is undone.'
    ] },
    { version: 'v0.3.157', date: '2026-12-24', changes: [
        'Copy your draft list from another of your teams. Add it after the gymnasts you already have, or replace them.',
        'When you add a gymnast to your draft list, you can change her spot right there. Tap the number and type another one. It works during a live draft too.'
    ] },
    { version: 'v0.3.156', date: '2026-12-24', changes: [
        'In the last 2 days before lineups lock, the Leaderboard shows everyone in your league which teams still need a lineup. Who\u2019s in a lineup stays hidden until the lock.'
    ] },
    { version: 'v0.3.155', date: '2026-12-24', changes: [
        'Griffin is on the Credits page, for help with the writing, early testing, data and easter eggs.'
    ] },
    { version: 'v0.3.154', date: '2026-12-24', changes: [
        'In a live draft, search for a school or pick it in the filters to see who\u2019s already drafted from it, and who has them.',
        'In a live draft, the top bar turns a soft green when you\u2019re up next.',
        'When you pick twice in a row in a live draft, the sound plays for each pick.'
    ] },
    { version: 'v0.3.153', date: '2026-12-24', changes: [
        'Gymnasts with short term injuries now show in the list when you pick gymnasts, with their injury icon. Only long term injuries are hidden at first.',
        'Hide injured has a switch for each, so you can change that. It\u2019s the same in live drafts, draft lists, trades and Gymnast stats.',
        'Most injuries come with no timeline. Those count as short term or unknown, so tap a gymnast\u2019s name to see what\u2019s known before you draft her.'
    ], designFixes: [
        'In light mode, toggles are a softer gray.'
    ] },
    { version: 'v0.3.152', date: '2026-12-24', changes: [
        'Tapping a gymnast now opens the same stats everywhere, including her NQS.',
        'You can change the last column to show her 9.9+ scores, her 9.95+ scores, the percentage of meets she competed in, or her team rank.',
        'Her scores open as trend lines. Tap a meet to see what she scored there, or switch to the list.',
        'Next to each score, it says when she\u2019s improving or steady.',
        'Your leagues show a freshman\u2019s last club season too.'
    ], fixes: [
        'Last season\u2019s scores no longer disappear after a gymnast\u2019s first score of 2027.'
    ] },
    { version: 'v0.3.151', date: '2026-12-24', designFixes: [
        'In light mode, the time left to set your lineup is easier to read on the last day.'
    ] },
    { version: 'v0.3.150', date: '2026-12-24', changes: [
        'Sharing from a locked week on Lineups now makes a picture of how your team did: your score and place that week, your best routine and event, and every score that counted.'
    ] },
    { version: 'v0.3.149', date: '2026-12-24', changes: [
        'Scoring potential can go by average, NQS or season high: in a live draft, on the finished draft page and beside your roster.',
        'In a Versus league\u2019s live draft, both sides\u2019 scoring potential shows while you pick. Tap them to see which events each teammate still needs gymnasts for.',
        'The finished draft page shows your side\u2019s scoring potential along with yours.',
        'You can sort and filter your draft list. The draft still goes by your own order.'
    ] },
    { version: 'v0.3.148', date: '2026-12-24', changes: [
        'In Versus and Duel leagues, a missed lineup no longer sinks your partner or your side. When the week locks, the site fills any event a player left empty with their top healthy gymnasts. Lineups shows which events it filled.',
        'Versus and Duel leagues no longer remove a team for missing 3 lineups in a row.'
    ] },
    { version: 'v0.3.147', date: '2026-12-24', changes: [
        'You can choose what the Share your team picture shows. Work out scoring potential by average, NQS or season high, turn the highlights and league ranks off, or add your whole roster.'
    ] },
    { version: 'v0.3.146', date: '2026-12-24', changes: [
        'Joining a league takes one screen now. You see when the draft is, name your team and join. Your colors are already picked, and you can change them.',
        'Before a live draft, the top of the Draft tab shows how much time is left and how many players are here. Keep it open, and the draft opens by itself when your league host starts it.',
        'The first time you\u2019re in a league with a live draft, a short guide explains how it works.',
        'With an empty draft list, Pick my own, Paste a list and the Gymcord list sit side by side.'
    ], designFixes: [
        'On phones, scores in your draft list don\u2019t run into the school logo anymore.'
    ] },
    { version: 'v0.3.145', date: '2026-12-24', changes: [
        'You can clear your whole draft list at once, during a live draft or on the Draft tab. It asks first, and you can undo it.',
        'In a Versus league\u2019s live draft, the Team tab can show your whole side, by its name: its scoring potential, and what each team adds to it.',
        'In a live draft, searching the draft pool for someone who\u2019s gone now shows her crossed out, with who drafted her.',
        'Draft pool has a new icon, and your team\u2019s events sit above the tabs.'
    ], designFixes: [
        'When you tap a number in your draft list to change it, the box is the size of the number instead of the whole row.',
        'The dots and numbers in your draft list line up, with less space between them.',
        'The question mark beside Autopick for me has a clearer icon, and its explanation isn\u2019t cut off on computers anymore.'
    ] },
    { version: 'v0.3.144', date: '2026-12-24', changes: [
        'The Gymcord list is now a new top 200. All-arounders who scored 39.4 or better last season come first, then gymnasts with three, two and one high-scoring events. In each group, whoever is most likely to go 9.95 comes first, and more meets last season count for more. Draft lists you already saved stay as they are.'
    ] },
    { version: 'v0.3.143', date: '2026-12-24', fixes: [
        'In a live draft on a phone, the sound for your turn works again after you switch apps or lock your screen. Before, it stayed off until you tapped the page.'
    ] },
    { version: 'v0.3.142', date: '2026-12-24', changes: [
        'The picture you get from Share your team now looks like the one from a live draft. It shows how your scoring potential ranks in your league, and whose averages count on each event.'
    ], designFixes: [
        'When a live draft ends, Share is in the top right corner and easier to see.'
    ] },
    { version: 'v0.3.141', date: '2026-12-24', designFixes: [
        'On phones, Lineups no longer repeats your team and league name at the top, so more of your team fits on the screen.'
    ] },
    { version: 'v0.3.140', date: '2026-12-24', changes: [
        'The Leaderboard tab has a trophy icon.'
    ] },
    { version: 'v0.3.139', date: '2026-12-24', designFixes: [
        'In light mode, orange buttons like Remove are darker, so the white words on them are easy to read.',
        'Tags on Trades like Won, Declined and Waiting are easier to read, and so are injury notes. A long-term injury now stands out in red, a day-to-day one in amber.',
        'Join a league and Copy partner link now show a link icon everywhere. Autodraft, Rename team, Hide taken gymnasts and Credits have new icons that fit them better.'
    ] },
    { version: 'v0.3.138', date: '2026-12-24', changes: [
        'You can search the FAQ.',
        'The FAQ now says how a draft works when your league isn\u2019t full.',
        'Updates has a clearer megaphone icon at the bottom of the page.'
    ], designFixes: [
        'On narrow phones, the week stays in the middle of the header.',
        'iPhones no longer zoom in when you tap a search box.'
    ], fixes: [
        'Some FAQ answers were out of date or missing details, so we fixed the ones on changing your team, waivers, missing a live draft, and getting a side or a partner.',
        'Pages download a little less: the font for accented letters only loads when a page shows one.'
    ] },
    { version: 'v0.3.137', date: '2026-12-24', changes: [
        'The bot now reminds everyone to set their lineups. It posts in #fantasy on Discord every Thursday at 6 PM ET during the season, starting January 7.'
    ] },
    { version: 'v0.3.136', date: '2026-12-24', changes: [
        'NQS is now right under Average in the list of scores to show on Lineups.'
    ] },
    { version: 'v0.3.135', date: '2026-12-24', designFixes: [
        'Analytics opens on your numbers, without the page name and team name above them.',
        'Versus and Duel leaderboards no longer repeat the week, your place or a side\u2019s total above the teams.',
        'On computers, the week sits in the middle of the header, over the menu.'
    ] },
    { version: 'v0.3.132', date: '2026-12-24', changes: [
        'In a live draft, and when you make a draft list, you can sort gymnasts by NQS, median, season high or Level 10 high, not only by average. Open the menu beside the event letters. Each row shows the score you sorted by.',
        'The button for sorting and filtering gymnasts is now a funnel.'
    ] },
    { version: 'v0.3.131', date: '2026-12-24', changes: [
        'In Duel leagues, the live draft shows who your partner is from the moment it starts. The list of teams shows everyone\u2019s partner.',
        'In Versus leagues, it shows your side and everyone else\u2019s.',
        'After the draft, the card on Lineups that says your team is drafted names your partner or side too. It stays until you tap the X, then it\u2019s gone for good on all your devices.'
    ] },
    { version: 'v0.3.129', date: '2026-12-24', changes: [
        'The Leaderboard tab has a medal icon. In the Lineups drop-down for scores, NQS now has a checked seal and Last 3 meets has a calendar with three dots.'
    ] },
    { version: 'v0.3.128', date: '2026-12-24', changes: [
        'League hosts can turn on hard mode for a live draft or an autodraft. It hides gymnasts\u2019 stats on the draft pages from everyone in the league until the draft ends, so you draft from your own knowledge and notes.',
        'In hard mode, a player with no draft list gets a random healthy gymnast each time the site picks for them.'
    ] },
    { version: 'v0.3.127', date: '2026-12-24', changes: [
        'Before the season, Leaderboard and Trades say what starts and when.',
        'Analytics shows an example of what you\u2019ll see once Week 1 scores are in.',
        'When Week 1 is practice, the Leaderboard shows its standings and says they don\u2019t count toward the season total.',
        'The Leaderboard opens on the teams, without the league name, settings and week summary above them. Versus and Duel leagues keep their score.',
        'After the draft, you can open any team from the Leaderboard to see its gymnasts.',
        'Versus leagues list teams under their side before the season too.'
    ], fixes: [
        'Trades said everything opens when the season starts, even in leagues where waivers start later.'
    ] },
    { version: 'v0.3.126', date: '2026-12-24', changes: [
        'Tips and pop-ups you\u2019ve already seen stay away on all your devices, not just the one you saw them on.'
    ] },
    { version: 'v0.3.125', date: '2026-12-24', changes: [
        'Text is calmer on every page: fewer sizes, and less of it is bold. Names look the same as before.',
        'Gymnast stats has a tidier top. Hiding taken gymnasts and downloading a spreadsheet are in the three dots.',
        'On the Draft tab and Gymnast stats, the logo shows the school, without the name beside it.'
    ], designFixes: [
        'School logos now sit in the middle of each row on the Draft tab.'
    ] },
    { version: 'v0.3.124', date: '2026-12-23', changes: [
        'If you leave a league after Week 1 locks, you can only rejoin if your league host lets you. Before that, you can come back with the invite code.',
        'League hosts: players who left are listed on the Host tab in Trades, with a button to let them rejoin.'
    ] },
    { version: 'v0.3.123', date: '2026-12-23', changes: [
        'If Gymcord Fantasy ever has to close for an update, you\u2019ll see a message that says so, and live drafts pause so nobody misses a pick.'
    ] },
    { version: 'v0.3.122', date: '2026-12-23', changes: [
        'In leagues where your whole roster can be up, like 30 on a roster and 30 up, the three dots on Lineups have a new choice: Put everyone up. It fills all four events at once, freshmen included.',
        'On phones, more gymnasts fit on the Lineups screen, and the checks are now to the right of the scores.',
        'Lineups is calmer to look at: softer green checks, lighter scores, and a hint of color on the home and away icons.',
        'Before the season, Lineups says once that the scores are from last season instead of marking every score.',
        'Share your team is now last in the three dots menu on Lineups.'
    ], fixes: [
        'On phones, switching to another event on Lineups now starts at the top of the list. It could open partway down.'
    ] },
    { version: 'v0.3.121', date: '2026-12-23', changes: [
        'If your league drafted outside the site, the dots for changing the order are gone from your team on the Draft tab. There was no draft order to set.'
    ], designFixes: [
        'On phones, the dots that move a gymnast on your draft list are easier to grab, and so are the ones in Edit order for your leagues. The row lights up when you touch them, and an empty space shows where it will land.'
    ], fixes: [
        'On phones, dragging the dots right away scrolled the page instead of moving the gymnast. You no longer have to hold them first.'
    ] },
    { version: 'v0.3.120', date: '2026-12-23', designFixes: [
        'On narrow phones, a long week like Week 10 UPCOMING now sits in the middle of the header too.'
    ] },
    { version: 'v0.3.119', date: '2026-12-23', designFixes: [
        'The X that closes a gymnast\u2019s stats has more room beside the scrollbar.'
    ] },
    { version: 'v0.3.118', date: '2026-12-23', changes: [
        'The Draft, Lineups, Leaderboard and Analytics tabs have new icons.',
        'In your league list on phones, a small gray symbol shows what a league needs: the Lineups symbol for a lineup to set or, for hosts, the Trades symbol for trades to review.',
        'The first time you open that list, short tips explain the Lineups symbol and your place.',
        'New league and team names can be up to 28 characters. Longer names you already have stay as they are.'
    ], designFixes: [
        'In your league list on phones, each name keeps to one line. Longer ones end in "...".',
        'The league you\u2019re in has a gray background and no check, so your places line up. Every league has more room.'
    ] },
    { version: 'v0.3.117', date: '2026-12-23', changes: [
        'New league icons: bars and floor. Beam has a new look.'
    ] },
    { version: 'v0.3.115', date: '2026-12-23', changes: [
        'On phones, your league\u2019s icon moved to the left corner, where the Gymcord logo was. It has more room around it, so it\u2019s easier to tap when you want to change leagues.',
        'The week in the header is bigger on phones, and it sits in the middle of the screen.'
    ], designFixes: [
        'On phones, your profile photo is now the same size as the league icon across from it.'
    ] },
    { version: 'v0.3.114', date: '2026-12-23', changes: [
        'If your league drafted outside the site, tapping the X next to a gymnast on the Draft tab now asks if you\u2019re sure first.',
        'Your team on the Draft tab has a search icon, so you can find a gymnast by name or school.',
        'The Draft tab is calmer: lighter scores and icons, a smaller Scoring potential, and a gray Share button there and on Lineups. The heading says how many gymnasts you have, like \u201c12 of 15 gymnasts\u201d.'
    ], designFixes: [
        'VT, UB, BB and FX were squeezed together on the Draft tab. They have more space now, on phones and computers.'
    ] },
    { version: 'v0.3.113', date: '2026-12-23', changes: [
        'On Lineups, every choice in the three-dot menu and in the drop-down for scores and sorting has an icon.',
        'While a week is open, Share your team is in the three-dot menu on Lineups instead of its own button.',
        'Once Week 1 scores are in, Lineups starts on each gymnast\u2019s most recent score instead of the average. If you pick something else, it stays on that.',
        'The first time you open your lineup, those two menus glow for a few seconds so you can find them.'
    ] },
    { version: 'v0.3.112', date: '2026-12-23', changes: [
        'You can put your leagues in any order. Open your league list and choose Edit order to drag them, move them with arrows or sort them A to Z. Your order follows you to every device, and on phones the leagues that need you still come first.',
        'A league you just joined or created says New in your league list the first time you open it.'
    ], designFixes: [
        'On computers, a long league list no longer runs off the bottom of the screen.'
    ] },
    { version: 'v0.3.111', date: '2026-12-23', changes: [
        'You can download gymnasts and their schools as a spreadsheet that opens in Excel, Google Sheets and Numbers. On Gymnast stats, set your filters and tap the download button.',
        'On the Trades page you can download everyone still in your league\u2019s draft pool. On the Draft tab you can download your draft list in order.'
    ] },
    { version: 'v0.3.110', date: '2026-12-23', changes: [
        'Tap a gymnast to see every score with its date and meet, newest first. Until she competes in 2027, you see her 2026 scores.',
        'Next to each average you can see how many meets it comes from, like \u201c5 of 6\u201d. It counts the meets her school competed in, and it shows on phones too.'
    ] },
    { version: 'v0.3.109', date: '2026-12-23', changes: [
        'When you choose gymnasts for a waiver claim, a trade or your draft list, the filter menu now lets you pick several schools and several conferences.',
        'You can also sort that list by last name, A to Z. Both work in the live draft too.',
        'Opening the school or conference list now gives it the whole menu, on Gymnast stats too, so you see more of it at once.'
    ], designFixes: [
        'In the live draft, the VT, UB, BB and FX labels no longer cover the top of the filter menu.'
    ] },
    { version: 'v0.3.108', date: '2026-12-23', changes: [
        'You can share a picture of your team any time in the season. Tap the share button on Lineups, or Share your team in the More menu.',
        'Copy picture and Download have icons now.',
        'The More tab now has three dots instead of a gear.'
    ] },
    { version: 'v0.3.107', date: '2026-12-23', designFixes: [
        'On phones, the scrollbar no longer covers what\u2019s at the right edge of a page, a pop-up or a list.',
        'The account button in the header no longer touches the edge of bigger phones.'
    ] },
    { version: 'v0.3.106', date: '2026-12-23', designFixes: [
        'In What\u2019s new and other pop-ups, the scrollbar no longer runs into the text.'
    ], fixes: [
        'What\u2019s new now shows when you open your league from a Discord link. It never shows during a live draft.'
    ] },
    { version: 'v0.3.105', date: '2026-12-23', changes: [
        'Drafting somewhere else? On Gymnast stats, tap Hide taken gymnasts and paste the names already taken to leave them out of the list. Only you see this, and you can put anyone back.'
    ] },
    { version: 'v0.3.104', date: '2026-12-23', changes: [
        'Gymnast stats can now show each gymnast\u2019s highest score on every event. Turn on High under Columns, or More stats on phones.',
        'Gymnast stats leaves out injured gymnasts at first. Tap Show injured to see them. On phones it\u2019s in the filter menu.',
        'The Gymnast stats filters let you pick several schools and several conferences at once.',
        'A thin line now separates each event on Gymnast stats, and the totals.',
        'The School column is off for everyone at first, since the school is under each name. You can turn it back on.'
    ] },
    { version: 'v0.3.103', date: '2026-12-23', changes: [
        'This page now lists bug fixes separately from what\u2019s new, with design bugs in their own list.'
    ] },
    { version: 'v0.3.102', date: '2026-12-23', fixes: [
        'A league you create or join is in your league list right away, even on a slow connection.',
        'If you create or join one on another device, it shows up when you come back to the site.'
    ] },
    { version: 'v0.3.101', date: '2026-12-23', changes: [
        'On phones, swipe down from the top of any page to refresh it. It also works when Gymcord Fantasy is on your home screen.'
    ] },
    { version: 'v0.3.100', date: '2026-12-23', changes: [
        'Pop-ups that take a moment to open now show that they\u2019re loading.'
    ], designFixes: [
        'While a page loads, the message is in the middle of the screen, and the bottom of the page waits until everything is there.'
    ] },
    { version: 'v0.3.99', date: '2026-12-23', changes: [
        'The What\u2019s new pop-up is roomier and easier to read.'
    ] },
    { version: 'v0.3.98', date: '2026-12-23', designFixes: [
        'On phones, the menu and the event tabs on Lineups no longer jump while you scroll. The row with the week scrolls away with the page, and it\u2019s back at the top.'
    ] },
    { version: 'v0.3.97', date: '2026-12-23', changes: [
        'When you create a league, Live draft is now first and already chosen. Autodraft is second, and We draft ourselves is third.'
    ], designFixes: [
        'When you create a league, the outline around your choice is now even on every side and corner.'
    ], fixes: [
        'If you create a second league right after the first, the pick order starts on random again.'
    ] },
    { version: 'v0.3.96', date: '2026-12-23', changes: [
        'When something big is added, a What\u2019s new pop-up shows it once, the next time you open the site.'
    ] },
    { version: 'v0.3.95', date: '2026-12-23', changes: [
        'If your league drafted outside the site, Your roster now shows school logos, every event\u2019s average and what your team could score in a week.',
        'Tap a name there for her stats, or VT, UB, BB or FX to sort. If you remove someone by accident, tap Undo.',
        'Share makes a picture of your whole team to post or save. Every Share button has a new arrow icon.'
    ] },
    { version: 'v0.3.94', date: '2026-12-23', designFixes: [
        'The X buttons are bigger and easier to see: on your draft list, in pop-ups, and in search boxes and filters.'
    ] },
    { version: 'v0.3.93', date: '2026-12-23', changes: [
        'New league icons, including vault, beam, a leotard, a hair bow, the SEC, Big Ten, Big 12 and ACC.',
        'Icons are easier to find when you create a league. League hosts can change theirs in League settings.',
        'When you join a league or change your team colors, see the league icon in your colors before you save, and swap the two.'
    ], designFixes: [
        'The unicorn league icon now looks like a unicorn.'
    ] },
    { version: 'v0.3.92', date: '2026-12-23', changes: [
        'On phones, leagues that need you are at the top of your list: a lineup to set or, for hosts, a trade to review. The rest show your place.'
    ] },
    { version: 'v0.3.90', date: '2026-12-23', changes: [
        'Ten more team colors, taken from real college teams: maroon, burnt orange, tan, brown, forest, sky, ocean, royal, navy and grape.',
        'Already in a league? Change your colors in Team settings.'
    ] },
    { version: 'v0.3.89', date: '2026-12-23', changes: [
        'On the Leaderboard, the arrow for moving up is green and the arrow for moving down is red.',
        'Duel Analytics is simpler: your pair\u2019s place and total are at the top, with the weekly chart right below.',
        'That chart now shows your pair\u2019s combined score against the average pair, instead of a line for each partner.'
    ] },
    { version: 'v0.3.88', date: '2026-12-23', changes: [
        'Locked weeks on Lineups are shorter: the cards under Team total are gone. An orange circle still marks a score that would have counted if she had been up.'
    ] },
    { version: 'v0.3.87', date: '2026-12-23', changes: [
        'Live draft: tap the bookmark beside a gymnast to add her to your draft list. On your turn, the next one on your list is at the top, ready to draft.',
        'On a computer, your draft list or any team stays open beside the draft pool. On phones, the draft board is one list with the newest pick first.',
        'While you wait for the draft to start, you can work on your draft list and see who\u2019s here.',
        'League hosts are asked before undoing a pick or picking for someone, so a stray tap can\u2019t change the draft.'
    ] },
    { version: 'v0.3.86', date: '2026-12-23', changes: [
        'On phones, your leagues open on a full screen, so they\u2019re all easy to find. Join and Create are always at the bottom.',
        'A league says \u201cLineups not yet set\u201d there until your Week 1 lineup is full. In later weeks it shows until you\u2019ve put someone up.'
    ] },
    { version: 'v0.3.85', date: '2026-12-23', changes: [
        'League hosts can close the Looking for players? card with the X. You can still post your league from League info.'
    ] },
    { version: 'v0.3.84', date: '2026-12-23', changes: [
        'Shorter, clearer wording on Why Gymcord Fantasy?'
    ] },
    { version: 'v0.3.83', date: '2026-12-23', changes: [
        'League hosts can see their Discord post before it goes up. Any league host can post, with no training or special role.',
        'After you create a league with a live draft or autodraft, posting it on Discord comes first. If you skip it, the Draft page reminds you.'
    ] },
    { version: 'v0.3.82', date: '2026-12-23', changes: [
        'Drafted early, and some picks aren\u2019t on a college roster? League hosts can fill those spots with placeholders, so every team is full. Placeholders can\u2019t go in lineups.',
        'It\u2019s for leagues that draft somewhere else, in League settings under Draft, until Week 1 locks. It also locks rosters.'
    ] },
    { version: 'v0.3.81', date: '2026-12-23', changes: [
        'New league formats. In Versus, the league splits into two sides. In Duel, everyone has a partner. Scores add up all season.',
        'Players can pick a side or ask someone to be partners, the site can pick at random, or the host can decide.',
        'The Leaderboard shows sides or pairs, and still shows individual places. Analytics has a page for your side or your pair.',
        'Hosts can change a league’s format until Week 1 locks, in League settings under Format.'
    ] },
    { version: 'v0.3.80', date: '2026-12-23', fixes: [
        'Works better with screen readers: the league menu, the league pages, Send feedback and the gymnast stats table now say what they are.'
    ] },
    { version: 'v0.3.79', date: '2026-12-23', changes: [
        'The bottom of every page is easier to scan: links are in two short lists with icons, and Send feedback sits beside them.',
        'Why Gymcord Fantasy? and the FAQ are linked on the front page and at the bottom of every page. Gymnast stats moved off the front page, and are still at the bottom.'
    ] },
    { version: 'v0.3.78', date: '2026-12-23', changes: [
        'New page, Why Gymcord Fantasy?, about what the site does and what\u2019s coming.'
    ] },
    { version: 'v0.3.77', date: '2026-12-23', changes: [
        'Lineups can pick for you: tap the three dots, then Select top. It puts up your best healthy gymnasts who have a meet, by the score you\u2019re viewing, and you can undo it.'
    ] },
    { version: 'v0.3.76', date: '2026-12-23', changes: [
        'League hosts have a third way to limit the draft: one gymnast per school on each team. Find it beside freshmen only and one conference.',
        'The draft skips schools a team already has. Waiver claims and trades for someone from the same school have to replace her.'
    ] },
    { version: 'v0.3.74', date: '2026-12-23', changes: [
        'The Gymcord list now leaves out injured gymnasts. They come back to it once they\u2019re healthy. Draft lists you already saved stay as they are.'
    ] },
    { version: 'v0.3.73', date: '2026-12-23', changes: [
        'Your draft list now shows every gymnast\u2019s vault, bars, beam and floor scores.',
        'On computers, the Add gymnasts pop-up is bigger, and only the lists in it scroll.',
        'Freshmen are now listed by their club highs, highest first, everywhere you add gymnasts. They come after everyone with college scores.'
    ] },
    { version: 'v0.3.72', date: '2026-12-23', changes: [
        'For league hosts: Make a move now goes one step at a time (drop, add, note).'
    ], designFixes: [
        'Pages and pop-ups fit phones, tablets and small laptops better, with less scrolling and nothing cut off at the side.',
        'Pop-ups where you pick a gymnast have one scroll bar instead of two, and use more of the screen.',
        'Long names and schools show in full, and gray text is easier to read in light and dark mode.',
        'On phones, the shading in the top menu covers the whole tab, not just its icon.'
    ] },
    { version: 'v0.3.71', date: '2026-12-23', changes: [
        'The pinned rules in each league\u2019s Discord channel now have a button that opens your team in that league.'
    ] },
    { version: 'v0.3.70', date: '2026-12-23', changes: [
        'League hosts can limit who can be drafted: freshmen only, or one conference. It\u2019s off unless you turn it on, when you create a league or under Draft in League settings.',
        'The draft, waivers and trades all follow the limit, and League info shows it.',
        'New leagues now draft in a random team order, in autodrafts and live drafts. League hosts can still set the order themselves. Leagues that already exist keep theirs.'
    ] },
    { version: 'v0.3.69', date: '2026-12-23', changes: [
        'The Analytics chart shows whether your scores are trending up or down, for your total or one event.',
        'Turn on Best possible score to see the points you left in the dungeon each week.'
    ] },
    { version: 'v0.3.68', date: '2026-12-23', changes: [
        'Everywhere you add gymnasts now works like the live draft\u2019s Draft pool: the best all-arounders come first, with a score for every event. That covers draft lists, waiver claims, trade requests and leagues drafted elsewhere.',
        'Injured gymnasts are hidden there until you choose to show them, and an icon marks them.',
        'Tap a name to see her stats, also when you choose who to drop.',
        'In a waiver claim or trade request, tap 1 Add or 2 Drop to go back and forth. Your choices stay put.',
        'On computers, you can send feedback from inside those pop-ups.'
    ] },
    { version: 'v0.3.67', date: '2026-12-23', changes: [
        'The bot now pins the league\u2019s rules in its private Discord channel, and updates them when the host changes the settings.'
    ], fixes: [
        'The Announce on Discord form no longer closes when you click outside it. If you close it, what you filled in is still there when you come back.'
    ] },
    { version: 'v0.3.66', date: '2026-12-23', changes: [
        'League hosts can rename a team, remove a team, or make another player the host: tap Manage beside a team on League info.',
        'A removed team\u2019s gymnasts go back to the draft pool. If it had already drafted, it keeps its past scores, and the host can bring it back.',
        'Hosts can delete a league, under Basics in League settings.'
    ] },
    { version: 'v0.3.65', date: '2026-12-23', changes: [
        'New on Lineups: tap the three dots, then Show trend lines, to see each gymnast\u2019s last 5 weeks under her scores. They start once she has two scores this season.'
    ] },
    { version: 'v0.3.64', date: '2026-12-23', fixes: [
        'Past lineups and Analytics now use the gymnasts each team had that week, so points stay put after a trade.'
    ] },
    { version: 'v0.3.63', date: '2026-12-23', changes: [
        'You now need to log in with Discord to send feedback, which keeps spam out.',
        'Credits now thank Harry Coo and more early testers.'
    ] },
    { version: 'v0.3.62', date: '2026-12-23', changes: [
        'Credits now start with the Gymcord members who helped, and what each of them did.'
    ] },
    { version: 'v0.3.61', date: '2026-12-23', changes: [
        'New feedback page you can link to: gymcorddiscord.github.io/fantasy/#/feedback.'
    ] },
    { version: 'v0.3.60', date: '2026-12-22', changes: [
        'The FAQ now says what\u2019s planned for starting a league after the season begins.'
    ] },
    { version: 'v0.3.58', date: '2026-12-23', changes: [
        'Week 1 is now practice: scores show, but they don\u2019t count toward the season total.',
        'Each team\u2019s lowest week after Week 1 is dropped, starting when Week 3 ends. Standings show which week each team drops.',
        'This is on for every league. Hosts can turn it off under Scoring in League settings.'
    ] },
    { version: 'v0.3.57', date: '2026-12-22', changes: IS_TEST_SITE
        ? [
              'Any league can be announced on Discord now, including ones that draft outside the site.',
              'When you announce a league, you choose if the bot makes a private channel for it.'
          ]
        : [
              'League hosts can announce a league in #fantasy on the Gymcord Discord. The button is on League info.',
              'The bot can make a private channel for your league and adds players when they join.',
              'Leagues can have a team limit.'
          ]
    },
    { version: 'v0.3.56', date: '2026-12-23', changes: [
        'You can now filter Gymnast stats by event, class, division, conference and school, and hide injured gymnasts.',
        'On computers, search, filters and columns share one row, so more of the table fits on the screen.'
    ] },
    { version: 'v0.3.54', date: '2026-12-22', changes: [
        'A team with no lineup 3 weeks in a row is removed, and its gymnasts go back to the draft pool. Lineups warns you after 2 missed weeks.',
        'Removed teams keep the points they earned. The league host can bring a team back from the Host tab in Trades.',
        'Hosts can turn this off in League settings. Leagues with no trades don\u2019t remove teams.'
    ] },
    { version: 'v0.3.53', date: '2026-12-22', changes: [
        'New FAQ page with answers about drafting, lineups, scores, trades, hosting and privacy. The link is at the bottom of every page.'
    ] },
    { version: 'v0.3.52', date: '2026-12-22', changes: [
        'Leagues can have the waiver wire and host-approved trades together.',
        'League hosts can pick the week waivers start.',
        'Waivers can run Monday to Thursday. Friday, Saturday and Sunday are no longer choices.'
    ] },
    { version: 'v0.3.50', date: '2026-12-22', changes: [
        'If the site is having trouble, it says so and tells you your saved teams are safe.',
        'A live draft pauses itself if nobody is in the draft room. Any player can resume it.'
    ], fixes: [
        'Lineups say \u201cNot in yet\u201d until a meet\u2019s scores load. DNC now only means a gymnast didn\u2019t compete.'
    ] },
    { version: 'v0.3.49', date: '2026-12-22', changes: [
        'Gymnast stats now shows freshmen\u2019s scores from their last club season, in gray and marked with their club level, thanks to Meet Scorebook.'
    ] },
    { version: 'v0.3.44', date: '2026-12-22', changes: [
        'League History, on the Trades page, now shows when the league host changes the rules or the draft order, and when a team leaves.'
    ] },
    ...(IS_TEST_SITE ? [DRAFT_FINISH_RELEASE] : []),
    { version: 'v0.3.42', date: '2026-12-22', changes: [
        'New leagues get stronger invite codes. Invite links and codes you\u2019ve already shared still work.'
    ] },
    ...(IS_TEST_SITE ? [DRAFT_CHECKS_RELEASE] : []),
    { version: 'v0.3.39', date: '2026-12-22', changes: [
        'Gymnast stats is no longer in the More menu. The link is at the bottom of every page, and easier to tap on phones.'
    ] },
    ...(IS_TEST_SITE ? [MEMBERS_ONLY_RELEASE] : []),
    ...(IS_TEST_SITE ? [DRAFT_STATS_RELEASE] : []),
    ...(IS_TEST_SITE ? [DRAFT_DESIGN_RELEASE] : []),
    ...(IS_TEST_SITE ? [TURN_SOUND_RELEASE] : []),
    { version: 'v0.3.34', date: '2026-12-22', designFixes: [
        'The home and away icons are back beside each name on Lineups.'
    ] },
    { version: 'v0.3.33', date: '2026-12-22', changes: [
        'Gymcord Fantasy has a shorter address: gymcorddiscord.github.io/fantasy. Old links and invites still work.',
        'If you added Gymcord to your phone\u2019s home screen, remove it and add it again from the new address.'
    ] },
    ...(IS_TEST_SITE ? [DRAFT_ROOM_RELEASE] : []),
    { version: 'v0.3.31', date: '2026-12-22', changes: [
        IS_TEST_SITE
            ? 'When you create a league, the draft time starts at an hour from now for a live draft, or 4 days from now for an autodraft.'
            : 'When you create an autodraft league, the draft time starts at 4 days from now.'
    ] },
    ...(IS_TEST_SITE ? [{ version: 'v0.3.30', date: '2026-12-22', changes: [
        'The Announce on Discord button is now purple with the Discord icon.',
        'After you post a league on Discord, the message has a link to the post.'
    ] }] : []),
    ...(IS_TEST_SITE ? [DISCORD_RELEASE] : []),
    { version: 'v0.3.28.1', date: '2026-12-22', fixes: [
        'Fixed last season\u2019s averages: scores now match Road to Nationals, and 122 gymnasts who were missing scores now have them.'
    ] },
    { version: 'v0.3.28', date: '2026-12-22', changes: [
        'Lineups on phones list your best scores first on every event, with injured and bye week gymnasts in their own group below.',
        'The event names and your counts stay on screen as you scroll. On a computer, click an event name to sort by it.',
        'Copying or clearing a lineup is now behind the three dots. If your connection drops partway, your saved lineup stays as it was.',
        'Credits now name who made the Gymcord draft list and the injury spreadsheet.'
    ], fixes: [
        'Copying last week no longer clears your lineup when last week was empty.',
        'Freshmen show as competing an event once they have a score on it.'
    ] },
    { version: 'v0.3.27', date: '2026-12-22', changes: [
        'Freshmen now show their best club score when you add gymnasts. Tap a name to see every event. Scores are from Meet Scorebook.'
    ] },
    { version: 'v0.3.26', date: '2026-12-22', changes: [
        'Your Discord photo is now your profile icon, and dark mode is in the menu under it.',
        'Gymnast stats is linked at the bottom of every page and has a Back button, and on phones it starts with just NQS. Tap More stats for the rest.',
        'Lineups no longer repeats injuries in a banner. The icon beside each name shows them.',
        'Only the league host can copy the invite link.'
    ] },
    { version: 'v0.3.25', date: '2026-12-22', changes: [
        'Credits now thank our early testers and list where the gymnastics data comes from.'
    ] },
    { version: 'v0.3.24', date: '2026-12-22', changes: [
        'New on the Draft tab: start with the Gymcord list, pick your own or paste a list. You can also take gymnasts off your list there.',
        'Adding gymnasts is simpler on phones, and search stays on screen as you scroll.',
        'Tap a name while adding gymnasts to see their stats. Anyone you add stays in place, marked Added.',
        'When the autodraft finishes, the Draft tab takes you to your new team.'
    ] },
    // Test dates exist only on the test site, so the live site doesn't announce them.
    ...(IS_TEST_SITE
        ? [{ version: 'v0.3.23', date: '2026-12-22', changes: [
              'Anyone signed in can pick a test date from the top bar to see the season ahead. Your leagues are look-only on a test date; tap Today to go back.'
          ] }]
        : []),
    { version: 'v0.3.22', date: '2026-12-22', changes: [
        IS_TEST_SITE
            ? 'Search your own draft list to find a gymnast and move them, on the Draft tab, in the pop-up and in live drafts.'
            : 'Search your own draft list to find a gymnast and move them, on the Draft tab and in the pop-up.',
        'Your draft list can be as long as you like.',
        IS_TEST_SITE
            ? 'See how many gymnasts you have on each event, and their average, on your draft list and in live drafts.'
            : 'See how many gymnasts you have on each event, and their average, on your draft list.',
        'Averages are labelled when you add gymnasts, and all-arounders show their all-around average.',
        'Filters are quicker: tap more than one class or division, hide injured gymnasts, and see which filters are on.'
    ], designFixes: [
        ...(IS_TEST_SITE ? ['In a live draft, event scores line up in columns, even when a gymnast skips an event or was picked for you.'] : [])
    ], fixes: [
        'Picking an event no longer hides gymnasts with no scores from last season.'
    ] },
    { version: 'v0.3.21', date: '2026-12-22', changes: [
        'League hosts can now turn off all trades, when creating a league or in League settings.'
    ] },
    { version: 'v0.3.20', date: '2026-12-22', changes: [
        'Better search everywhere: exact matches come first, then names and schools that start with what you typed. \u201cgreen\u201d now finds Greenville gymnasts too.',
        'Schools also come up by their other names, like LIU, OSU or Southern Connecticut.',
        'On phones, gymnast stats show one column per event, so all four fit on the screen. Averages are in the Columns menu.'
    ] },
    ...(IS_TEST_SITE ? [PRACTICE_RELEASE] : []),
    { version: 'v0.3.18', date: '2026-12-22', changes: [
        'Creating a league is shorter: the less-used choices are folded away, and Next is always on screen.',
        'You can type the number of gymnasts per team.',
        'When your league is ready, copy the invite link with one tap and see your draft time.'
    ], fixes: [
        'Closing the pop-up keeps what you typed, and clicking outside it no longer closes it.'
    ] },
    { version: 'v0.3.17', date: '2026-12-22', changes: [
        'Add Gymcord Fantasy to your phone\u2019s home screen. It gets its own icon and opens full screen. \u201cAdd to your phone\u201d at the bottom of any page has the steps.'
    ] },
    ...(IS_TEST_SITE ? [LIVE_DRAFT_RELEASE] : []),
    { version: 'v0.3.15', date: '2026-12-22', changes: [
        'League hosts can have the site draw the autodraft team order at random, when creating a league or in League settings.'
    ] },
    { version: 'v0.3.14', date: '2026-12-22', changes: [
        'A calmer Draft tab: your list comes first, with the draft time beside it on bigger screens.',
        'Add or remove gymnasts from the top of your list. Tap a number to type a new spot, and undo your last move.',
        'Tap a gymnast\u2019s name on your draft list to see their stats.'
    ] },
    { version: 'v0.3.13', date: '2026-12-22', changes: [
        'A simpler draft list pop-up: drag gymnasts, or tap a number and type a new spot.',
        'Paste a list of names to add them all to your draft list at once.',
        'Filter gymnasts by class, division or conference when you build your draft list.',
        'Your draft list saves as you go, and you can undo the last change.',
        'A quick guide shows how to add, filter and reorder the first time you open it.'
    ] },
    { version: 'v0.3.12', date: '2026-12-22', changes: [
        'Drag gymnasts to reorder your draft list right on the Draft tab. It saves as you go.'
    ] },
    { version: 'v0.3.11', date: '2026-12-22', changes: [
        'Much less color. Menus, tabs and scores are gray; green marks the main button, the gymnasts you put up, full events and the scores that counted.',
        'On phones, locked lineups show the scores first. Tap \u201cWhat the marks mean\u201d for the key.',
        'On Trades, Next waivers is folded so your claims come first. Tap it to see the waiver order.'
    ], designFixes: [
        'The list of weeks opens properly on phones.'
    ] },
    { version: 'v0.3.10', date: '2026-12-22', changes: [
        'When you\u2019re logged in, the site opens your league: the Draft tab before your draft, Lineups after it.',
        'No league yet? You go straight to joining or starting one.'
    ] },
    { version: 'v0.3.9', date: '2026-12-22', changes: [
        'After an autodraft, open More and tap Draft results to see every pick in order and why you got each gymnast.',
        'League info says how your league drafts: autodraft, or on Discord.'
    ] },
    { version: 'v0.3.8', date: '2026-12-22', changes: [
        'Shorter trade rules.'
    ], designFixes: [
        'The buttons for adding a pasted list of gymnasts fit on phones.'
    ] },
    { version: 'v0.3.7', date: '2026-12-22', changes: [
        'Clearer wording on every page.',
        'On phones, the tabs have names.',
        'An invite link takes you straight to the league.',
        'Gymnast stats is in the More menu from any league page.',
        'Lineup warnings name the gymnasts who are injured or have no meet.',
        'When the season ends, the leaderboard shows the winner.'
    ], designFixes: [
        'On phones, the feedback button no longer covers the page.'
    ] },
    { version: 'v0.3.6', date: '2026-12-22', changes: [
        'The site opens faster, especially on phones.',
        'Gymnast stats load in about half the time, and searching them is instant.'
    ] },
    { version: 'v0.3.5', date: '2026-12-22', fixes: [
        'League hosts who aren\u2019t playing can now open their league and use every host tool.',
        'Waivers keep running if a claimed gymnast leaves the draft pool, changing the waiver day waits for the next one, and automatic draft picks choose healthy gymnasts first.'
    ] },
    ...(IS_TEST_SITE ? TEST_SITE_RELEASES : []),
    { version: 'v0.3.3', date: '2026-12-22', changes: [
        'Gymnasts who aren\u2019t on a team are now called the draft pool.'
    ] },
    { version: 'v0.3.2', date: '2026-12-22', changes: [
        'Before an autodraft runs, every league tab says the draft hasn\u2019t happened yet, and the week shows Preseason.',
        'League hosts can change the autodraft date and time in league settings.'
    ], designFixes: [
        'The header no longer jumps around when you scroll.'
    ] },
    { version: 'v0.3.1', date: '2026-12-22', changes: [
        'Injured gymnasts are marked, with a short note on each.'
    ] },
    {
        version: 'v0.3.0',
        date: '2026-12-22',
        changes: [
            'Pop-ups open full screen on phones, and the page behind them stays still.',
            'Autodraft leagues show a countdown to the draft on the league page.',
            'Add the Gymcord list to your draft list in one tap.',
            'Times show in your own time zone.',
            'Hosts have to schedule the autodraft by Jan 7 at noon ET.',
            'Gymnast stats load faster and show 200 at a time.',
            'Fonts now load from Gymcord, not Google.',
            'Version history page (this one).'
        ]
    },
    {
        version: 'v0.2.0',
        date: '2026-12-21',
        changes: [
            'Weekly lineups with a Friday lock, a leaderboard, and analytics.',
            'Waiver wire, injury trade requests and trade history.',
            'Autodraft with your own draft list.',
            'League info page with your league\u2019s rules.',
            'School logos and a public gymnast stats page.',
            'Log in with Discord from the home page.'
        ]
    }
];
