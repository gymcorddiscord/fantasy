import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LIVE_DRAFTS } from './liveDraft';
import { autodraftDeadline, formatLock, lockAt, lockDayTime, SeasonState } from './season';

/**
 * Questions and answers on #/faq. Describe what the site does today, and
 * update an answer in the same release that changes its rule. Times are worked
 * out from the season calendar, so they show in the reader's own time zone.
 *
 * Answers that repeat rules set elsewhere:
 *  - "Changing your team": trade choices and when claims open (lib/trades.ts, CreateLeague.tsx).
 *  - "Scores": when the Road to Nationals loader runs (database job gymcord-rtn-nightly).
 *  - "What if I miss the live draft?": autopick rules (LiveDraft.tsx).
 *  - "What types of leagues can I run?": PRESETS in CreateLeague.tsx.
 *  - "Privacy and security": must match the Terms & Privacy page (gymcord-home, terms.html).
 */
const TERMS = (
    <a href="https://gymcorddiscord.github.io/gymcord-home/terms.html" target="_blank" rel="noopener noreferrer">
        Terms &amp; Privacy
    </a>
);

export interface Question {
    q: string;
    a: ReactNode;
}

export interface QuestionGroup {
    title: string;
    items: Question[];
}

export function faqGroups(season: SeasonState): QuestionGroup[] {
    const week1 = lockAt(season.season, 1);
    const lock = lockDayTime(week1);

    return [
        {
            title: 'Getting started',
            items: [
                {
                    q: 'Who can create or join a league?',
                    a: (
                        <p>
                            Any member of the Gymcord Discord. Log in with the Discord account you use there. To join a league, you also need its invite link or code from the
                            league host. Playing is free, with no ads. Anyone can look at <Link to="/public/gymnasts">gymnast stats</Link> without logging in.
                        </p>
                    )
                },
                {
                    q: 'How do I join a league?',
                    a: <p>Ask the league host for the invite link or code. Open the link, or choose Join a league and paste the code. Then pick a team name and colors.</p>
                },
                {
                    q: 'Can I be in more than one league?',
                    a: <p>Yes. You have a separate team in each one. Switch between them from the menu at the top of the page.</p>
                },
                {
                    q: 'Is there an app?',
                    a: (
                        <p>
                            It’s a website you can put on your phone’s home screen, where it opens full screen. <Link to="/add-to-phone">Add to your phone</Link> has the steps.
                        </p>
                    )
                }
            ]
        },
        {
            title: 'Drafting',
            items: [
                {
                    q: 'How does the draft work?',
                    a: (
                        <>
                            <p>Your league host picks one of these:</p>
                            <ul>
                                <li><strong>Autodraft:</strong> you rank the gymnasts you want, and the site drafts every team from those lists.</li>
                                {LIVE_DRAFTS && <li><strong>Live draft:</strong> everyone comes to the site at the same time and takes turns picking on a clock.</li>}
                                <li><strong>Draft somewhere else:</strong> your league drafts on Discord or anywhere you like, then each player adds the gymnasts they drafted. If some picks aren’t on a college roster, the league host can fill those spots with placeholders, which can’t go in lineups.</li>
                            </ul>
                            <p>In drafts on this site, the team order is drawn at random unless your league host sets it.</p>
                            <p>Two teams in the same league can’t have the same gymnast.</p>
                        </>
                    )
                },
                {
                    q: 'What if I don’t make a draft list?',
                    a: (
                        <p>
                            In a draft on this site, you get the best healthy gymnast left each time the site picks for you. If your league drafts only freshmen, it’s the healthy freshman with the best club all-around score left. If you’re short on time, add the ready-made
                            Gymcord list on the Draft tab and change it from there.
                        </p>
                    )
                },
                {
                    q: 'What is hard mode?',
                    a: (
                        <p>
                            A league host can turn it on for {LIVE_DRAFTS ? 'a live draft or an autodraft' : 'an autodraft'}. Gymnasts’ stats are hidden on the draft pages from everyone in the league,
                            the host too, so you draft from your own knowledge and notes. There’s no Gymcord list, and without a draft list you get a random healthy gymnast each time the site picks for you.
                            Stats come back when the draft ends. The Gymnast stats page stays open to everyone, so it works on the honor system.
                        </p>
                    )
                },
                ...(LIVE_DRAFTS
                    ? [
                          {
                              q: 'What if I miss the live draft?',
                              a: (
                                  <p>
                                      Make a draft list before it starts. When your time runs out, the site picks the top gymnast left on your list. If you know you can’t be
                                      there, turn on autopick in the draft room. If nobody is in the room, the draft pauses until a player comes back and resumes it.
                                  </p>
                              )
                          }
                      ]
                    : [])
            ]
        },
        {
            title: 'Lineups',
            items: [
                {
                    q: 'When do lineups lock?',
                    a: (
                        <p>
                            Every {lock.day} at {lock.time}. Week 1 locks {formatLock(week1)}. Once a week locks, you can’t change it, and you can see everyone else’s lineup.
                        </p>
                    )
                },
                {
                    q: 'What do “up” and “count” mean?',
                    a: (
                        <p>
                            “Up” is how many gymnasts you can put on each event. “Count” is how many of their scores go toward your total. If your league is 10 up, 5 count,
                            you put up to 10 gymnasts on vault and your best 5 vault scores count.
                        </p>
                    )
                },
                {
                    q: 'What if I forget to set a lineup?',
                    a: (
                        <>
                            <p>
                                In a Solo league, a week with no lineup scores 0, though most leagues drop your lowest week. Lineups don’t carry over by themselves, so set one early and use Copy to later weeks, behind the three dots on
                                Lineups. You can still change each week until it locks.
                            </p>
                            <p>
                                In Solo leagues, Lineups shows a warning after 2 weeks in a row with no lineup. After 3, and at least 6 days of warning, your team is removed and its
                                gymnasts go back to the draft pool. You keep the points you earned, and only the league host can bring your team back. Hosts can turn
                                this off in League settings, and leagues with no trades don’t remove teams.
                            </p>
                            <p>
                                Versus and Duel leagues work differently, so your partner or side doesn’t lose over one missed lineup. When the week locks, the site fills any
                                event you left empty with your healthy gymnasts who have a meet, best averages first. It won’t add to an event where you picked even one
                                gymnast, so it’s still better to set your own. Lineups shows which events the site filled, and no team is removed for missing lineups.
                            </p>
                        </>
                    )
                },
                {
                    q: 'If I leave a league, can I come back?',
                    a: (
                        <p>
                            Until Week 1 locks, yes, with the invite code. After that, only if your league host lets you. Either way you start with an empty roster, because your gymnasts
                            went back to the draft pool.
                        </p>
                    )
                }
            ]
        },
        {
            title: 'Scores',
            items: [
                {
                    q: 'How is my score worked out?',
                    a: (
                        <p>
                            Each week, your best scores on vault, bars, beam and floor are added together. Weekly scores add up all season, and the highest total wins the league.
                        </p>
                    )
                },
                {
                    q: 'Does every week count?',
                    a: (
                        <>
                            <p>Not in most leagues. Unless your league host turns it off:</p>
                            <ul>
                                <li><strong>Your league’s first week is practice.</strong> You see your score, but it doesn’t go toward your season total.</li>
                                <li>
                                    <strong>Your lowest week is dropped.</strong> The practice week isn’t part of this, and dropping starts once two more weeks have ended. A week you missed counts as a 0, so it can be the
                                    one dropped.
                                </li>
                            </ul>
                            <p>League info, in your league’s menu, says what your league does.</p>
                        </>
                    )
                },
                {
                    q: 'What if a gymnast doesn’t compete, or competes twice?',
                    a: (
                        <p>
                            If she doesn’t compete, she scores 0. That only hurts if you don’t have enough other scores to count. If she has two meets in one week, her better
                            score on each event is used.
                        </p>
                    )
                },
                {
                    q: 'When do scores show up?',
                    a: (
                        <p>
                            Usually the evening of the meet or overnight. Until then, Lineups says “Not in yet”. Scores come from Road to Nationals, so a score has to be there first. If it’s corrected there later,
                            your total can change too.
                        </p>
                    )
                },
                {
                    q: 'Which meets count?',
                    a: (
                        <p>
                            Meets from when Week 1 locks through the conference championships, though the first week is only practice in most leagues. Earlier meets, regionals and nationals don’t count. Each week runs from one lock to the next.
                        </p>
                    )
                },
                {
                    q: 'What happens if teams tie?',
                    a: <p>The team with more weekly wins ranks higher (a practice week isn’t a win). If that’s even too, it’s the team with the better score in the latest week.</p>
                }
            ]
        },
        {
            title: 'Changing your team',
            items: [
                {
                    q: 'Can I change my team after the draft?',
                    a: (
                        <>
                            <p>It depends on your league. A league can use the waiver wire, host-approved trades or both. League info, in your league’s menu, says what yours does.</p>
                            <ul>
                                <li><strong>Waiver wire:</strong> you claim gymnasts from the draft pool, which is everyone not on a team.</li>
                                <li><strong>Host-approved trades:</strong> you ask the league host to swap one of your gymnasts for someone in the draft pool.</li>
                                <li><strong>No trades:</strong> you keep the same team all season.</li>
                            </ul>
                            <p>
                                Trade requests open when Week 1 locks. Waivers start in the week your league host picked: if that’s Week 3, claims open when Week 2 locks.
                            </p>
                        </>
                    )
                },
                {
                    q: 'How do waivers work?',
                    a: (
                        <p>
                            On Trades, pick the gymnast you want and who you’d drop for her. If your roster has room, you don’t have to drop anyone. Claims are settled once a week, on the day your
                            league host chose. The team lowest in
                            the standings goes first. If nobody has a season total yet, the last team in the draft order does. Other teams can’t see your claims.
                        </p>
                    )
                },
                {
                    q: 'When can I use a gymnast I just added?',
                    a: <p>In the next week that hasn’t locked. Add her to that lineup yourself.</p>
                },
                {
                    q: 'What can I do if my gymnast gets hurt?',
                    a: (
                        <p>
                            Take her out of any week that hasn’t locked. To replace her, claim someone on waivers or ask your league host for a swap, whichever your league allows. Injury
                            icons are updated by hand, so they can be behind the news.
                        </p>
                    )
                }
            ]
        },
        {
            title: 'Hosting a league',
            items: [
                {
                    q: 'How do I start a league?',
                    a: (
                        <p>
                            Choose Create a league from the menu at the top. You pick the scoring, the draft and how teams can change, then send your players the invite link. You can
                            host without playing. Looking for players? Tap Preview my Discord post on League info. You see the post first, then our bot puts it in the Gymcord Discord. Any league host can do this.
                        </p>
                    )
                },
                {
                    q: 'What types of leagues can I run?',
                    a: (
                        <>
                            <p>Pick a format:</p>
                            <ul>
                                <li><strong>Solo:</strong> every team for itself.</li>
                                <li><strong>Versus:</strong> two sides. Each side’s score is its teams’ season totals added up.</li>
                                <li><strong>Duel:</strong> teams of two. You each have your own team, and your season totals add up.</li>
                            </ul>
                            <p>Then pick a scoring setup, or set your own numbers:</p>
                            <ul>
                                <li><strong>Standard:</strong> 20 gymnasts per team, 10 up, 5 count.</li>
                                <li><strong>Hardcore:</strong> 20 gymnasts, 5 up, 5 count, so every score you put up counts.</li>
                                <li><strong>Florida:</strong> 20 gymnasts, 20 up, 5 count, so your whole team can go up.</li>
                                <li><strong>Deep:</strong> 30 gymnasts, 20 up, 5 count.</li>
                            </ul>
                            <p>
                                Next, choose {LIVE_DRAFTS ? 'an autodraft, a live draft or a draft somewhere else' : 'an autodraft or a draft somewhere else'}. After the
                                draft, teams can change through a waiver wire, host-approved trades, both, or not at all. If you use waivers, you pick the day they run, Monday
                                to Thursday Eastern time, and the week they start. You can also give your league a theme, or limit the draft: freshmen only, one conference only, or one gymnast per school on each team. The first week is practice and each team’s lowest week is dropped, unless you turn that off under Scoring in League settings.
                            </p>
                        </>
                    )
                },
                {
                    q: 'Can I remove a team, or hand my league to someone else?',
                    a: (
                        <p>
                            Yes. On League info, tap Manage beside a team to rename it, remove it, or make that player the league host. A team removed after the draft keeps its
                            past scores, its gymnasts go back to the draft pool, and you can bring it back. To delete the whole league, go to Basics in League settings. You can’t undo that. None
                            of these work while a draft is running.
                        </p>
                    )
                },
                {
                    q: 'I told my league we were hosting on Gymlytics. Should I host on Gymcord Fantasy instead?',
                    a: (
                        <>
                            <p>
                                That’s up to you, the league host. Some players may be unhappy, and may want to leave the league, if you “change the rules” this late. You can
                                poll your players or make an executive decision.
                            </p>
                            <p>If your league has already been added to Gymlytics, players probably won’t want to switch to Gymcord Fantasy.</p>
                        </>
                    )
                },
                {
                    q: 'When does the draft have to happen?',
                    a: <p>A draft on this site has to be by {formatLock(autodraftDeadline(season.season))}, the day before Week 1 locks.</p>
                },
                {
                    // Not built yet (planned for early January 2027). Reword as available when it ships.
                    q: 'Can I start a league after the season begins?',
                    a: (
                        <p>
                            Not yet, but it’s coming in January. You’ll be able to create a league and draft until January 31. Your league will start with the first Friday
                            lock after the day your draft finishes, and earlier meets won’t count for anyone in it. If you finish on Tuesday, January 19, you’d start in Week 3,
                            which locks Friday, January 22. For now, plan to draft before Week 1 locks.
                        </p>
                    )
                },
                {
                    q: 'How do players get a side or a partner?',
                    a: (
                        <>
                            <p>
                                You decide when you create the league. Players can pick a side when they join, or ask each other to be partners. The site can also pick at random, or you can place
                                everyone yourself in League settings, under Format. Anyone left over gets a place at random when the draft starts, or when Week 1 locks if you draft somewhere else.
                            </p>
                            <p>
                                Versus and Duel need an even number of teams, so the draft waits until there is one. It stops waiting 12 hours before Week 1 locks. You can move people, or change
                                the format, until Week 1 locks.
                            </p>
                        </>
                    )
                },
                {
                    q: 'Can I change the rules later?',
                    a: (
                        <p>
                            Most of them, in League settings. New Up and Count numbers never change weeks that have already locked. Turning the practice week and dropped lowest week on or off changes season totals right away. The kind of draft can’t be changed once the league is created. Your players
                            can see what changed in History, on the Trades page.
                        </p>
                    )
                }
            ]
        },
        {
            title: 'Privacy and security',
            items: [
                {
                    q: 'How secure is the site?',
                    a: (
                        <p>
                            You log in through Discord, so we never see your password, and we never ask for payment details. Only Gymcord members can play, and other players can’t
                            change your lineup. The site is run by volunteers, and no website can promise perfect security. If something looks off, use Send feedback at the bottom of
                            any page.
                        </p>
                    )
                },
                {
                    q: 'Is my data private?',
                    a: (
                        <>
                            <p>Some of it. Other players can’t see your email address, your draft list, your waiver claims before they’re settled, or your lineup before it locks.</p>
                            <p>
                                Your Discord name, team name, leagues, roster and locked lineups aren’t private, so don’t put anything personal in a team name. To have your data
                                deleted, message an admin in the Gymcord Discord. {TERMS} lists everything we store.
                            </p>
                        </>
                    )
                },
                {
                    q: 'Does Gymcord sell my data?',
                    a: (
                        <p>
                            No. We don’t sell your data or share it with advertisers. It’s shared only with Discord and Supabase, the services that run the login and the database.{' '}
                            {TERMS} has the details.
                        </p>
                    )
                }
            ]
        },
        {
            title: 'Getting help',
            items: [
                {
                    q: 'Something looks wrong. Who do I tell?',
                    a: (
                        <p>
                            For your league’s rules or a roster mistake, ask your league host. For a wrong score or a problem with the site, use Send feedback at the bottom of any page
                            and say which league and gymnast it’s about. You need to be logged in to send it.
                        </p>
                    )
                }
            ]
        }
    ];
}
