import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LIVE_DRAFTS } from './liveDraft';
import { autodraftDeadline, formatLock, lockAt, lockDayTime, SeasonState } from './season';
import { NOTICE, LONGEST_TURN, SHORTEST_TURN, SLOW_DRAFT, turnLength } from './slowDraft';
import { LIST_STATS } from './statMeanings';
import { AVERAGES_SEASON } from './api';
import { WAIVER_FIRST_OPTIONS } from './trades';

/**
 * Questions and answers on #/faq. Describe what the site does today, and
 * update an answer in the same release that changes its rule. Times are worked
 * out from the season calendar, so they show in the reader's own time zone.
 *
 * Answers that repeat rules set elsewhere:
 *  - "Changing your team": trade choices and when trade lists open (lib/trades.ts, CreateLeague.tsx).
 *  - "Scores": when the Road to Nationals loader runs (database job gymcord-rtn-nightly).
 *  - "What if I miss the live draft?": autopick rules (LiveDraft.tsx).
 *  - "Can we draft before the league is full?": live_draft_start and join_league in the database.
 *  - "What types of leagues can I run?": PRESETS in CreateLeague.tsx.
 *  - "What do the stats on my draft list mean?": the words are in lib/statMeanings.ts.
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
    /** Words people may search for that aren't in the question. */
    also?: string;
    /** For links that open this question: #/faq?open=waivers */
    id?: string;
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
                            league host. Playing is free, with no ads. <Link to="/gymnasts">Gymnast stats</Link> are for members too.
                        </p>
                    )
                },
                {
                    q: 'How do I join a league?',
                    also: 'sign up signup register',
                    a: <p>Ask the league host for the invite link and open it. If you only have a code, <Link to="/join">enter it here</Link>. If the league is posted in the Fantasy channel on Discord, you can also tap <strong>Join league</strong> on the post. Then pick a team name and colors.</p>
                },
                {
                    q: 'Can I play by myself?',
                    also: 'alone solo single one person nobody joined',
                    a: (
                        <p>
                            Yes. Create a league with the Solo format and set <strong>Teams in the league</strong> to 1. You draft a team and set lineups every week. You can also swap gymnasts with the draft pool if your
                            league’s settings allow it. Versus and Duel need at least two players.
                        </p>
                    )
                },
                {
                    q: 'Can I be in more than one league?',
                    a: <p>Yes. You have a separate team in each one. Switch between them from the menu at the top of the page.</p>
                },
                {
                    q: 'If I leave a league, can I come back?',
                    a: (
                        <p>
                            Until the draft is done, yes, with the invite code. If your league drafted somewhere else, that’s until Week 1 locks. After that, only if your league host lets you. Either way you start with an empty roster, because your gymnasts
                            went back to the draft pool.
                        </p>
                    )
                },
                {
                    q: 'Is there an app?',
                    also: 'iphone android download install',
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
                                {LIVE_DRAFTS && <li><strong>Slow draft:</strong> {SLOW_DRAFT}</li>}
                                {LIVE_DRAFTS && <li><strong>Wheelie draft:</strong> a live or slow draft where you spin a wheel on your turn. It gives you a school or a theme to pick from, or your next gymnast.</li>}
                                <li><strong>Google Sheet:</strong> your league takes turns in a sheet your league host makes, then each player adds the gymnasts they drafted. It works the same if you drafted before the league was created. If some picks aren’t on a college roster, the league host can fill those spots with placeholders, which can’t go in lineups.</li>
                            </ul>
                            <p>In drafts on this site, the team order is drawn at random unless your league host sets it.</p>
                            <p>Two teams in the same league can’t have the same gymnast.</p>
                        </>
                    )
                },
                {
                    q: 'When does the draft have to happen?',
                    also: 'deadline',
                    a: <p>A draft on this site has to be by {formatLock(autodraftDeadline(season.season))}, the day before Week 1 locks. If you draft somewhere else, everyone needs to add their gymnasts before Week 1 locks.</p>
                },
                {
                    q: 'What if I don’t make a draft list?',
                    a: (
                        <p>
                            In a draft on this site, you get a competitive and healthy gymnast who hasn’t been taken each time the site picks for you. It takes the highest average that’s left. If your league drafts only freshmen, you get the healthy freshman left with the best club all-around score. If you’re short on time, add the ready-made
                            Gymcord list on the Draft tab and change it from there.
                        </p>
                    )
                },
                {
                    q: 'How long should my draft list be?',
                    a: (
                        <p>
                            Before an autodraft, your Draft tab suggests a number. It goes by how many teams are in your league and how many gymnasts each one drafts. You don’t have to reach it, and it’s an estimate, so a list that long can still run out. If yours does, the site picks for you.
                        </p>
                    )
                },
                {
                    q: 'What do the stats on my draft list mean?',
                    also: 'statistics numbers definitions glossary',
                    a: (
                        <>
                            <p>Your list shows averages until you pick something else in the menu beside its search box. Picking one only changes the numbers, never the order of your list.</p>
                            <dl>
                                {LIST_STATS.map((s) => (
                                    <div key={s.value}>
                                        <dt>{s.label}</dt>
                                        <dd>{s.means}</dd>
                                    </div>
                                ))}
                            </dl>
                            <p>Lineups has the same stats, plus home and away averages. On Lineups, each one changes to this season’s number once a gymnast has one, except NQS, Level 10 high and rank on team.</p>
                            <p>On your draft list, the strongest numbers are green, except Level 10 highs, which are scored differently from college. In hard mode, stats are hidden until the draft ends.</p>
                        </>
                    )
                },
                {
                    q: 'How do theme rounds work?',
                    id: 'theme-rounds',
                    also: 'themes theme each round conference seniors freshmen transfers order',
                    a: (
                        <>
                            <p>
                                Every round of the draft has its own theme, like Big Ten seniors, gymnasts from Texas or schools with cat mascots, and everyone gets a gymnast who fits it. The league host picks a theme for each round when creating a league, and can change them or their order in League settings until the draft starts. Themes only use gymnasts from your league’s draft pool.
                            </p>
                            {LIVE_DRAFTS && (
                                <p>
                                    In a live or slow draft, a wheel can pick each round’s theme instead. Each round starts with a different person, and that person spins the theme. That’s why these leagues always use the rotating order. Both kinds work with a wheel for schools or gymnasts too: it only has ones that fit the round’s theme. Each round can also have its own wheel, for schools or for gymnasts. Or everyone spins for a theme of their own on every turn, and every team gets each theme once, in its own random order.
                                </p>
                            )}
                            <p>
                                If nobody who fits is left for your team, you can pick anyone. That’s also true if the only ones left are out for the season. When the site picks for you, it takes the top gymnast on your draft list who fits. If nobody on your list fits, the site chooses someone who does.
                            </p>
                            <p>
                                The themes last all season. When a gymnast leaves a team, her replacement has to fit the same theme. If nobody who fits is left, you can add anyone. In a round for injured gymnasts, anyone who was injured when the draft started or later counts, even if she’s healthy now.
                            </p>
                        </>
                    )
                },
                {
                    q: 'What are aliases?',
                    a: (
                        <>
                            <p>
                                In a league with aliases, players draft names (e.g. Pokemon, ice skaters, female basketball players). Each one stands for a gymnast, and you find out who when the draft ends. The league host turns it on under “Who can be drafted?” and adds the names.
                            </p>
                            <ul>
                                <li>If the host has a team, the site matches the aliases to the host’s list of gymnasts at random. Nobody knows who’s who, the host included.</li>
                                <li>If the host doesn’t have a team, they match each alias to a gymnast themselves.</li>
                                <li>If your time runs out and you have no draft list, you get a random alias.</li>
                                <li>Trades stay a surprise too. You add an alias, and find out who it is when the trade goes through.</li>
                                <li>If your league drafted somewhere else, aliases are only for trades. The league host turns them on in League settings, under Trades.</li>
                                <li>Once a gymnast has been on a team, everyone knows who it is. After a drop, that gymnast goes by their own name.</li>
                                <li>Aliases don’t go together with hard mode, a wheelie draft, theme rounds or limits on who can be drafted.</li>
                            </ul>
                        </>
                    )
                },
                {
                    q: 'What is hard mode?',
                    a: (
                        <p>
                            A league host can turn it on for {LIVE_DRAFTS ? 'a live draft or an autodraft' : 'an autodraft'}. Gymnasts’ stats are hidden on the draft pages from everyone in the league,
                            the host too, so you draft from your own knowledge and notes. There’s no Gymcord list, and without a draft list you get a random healthy gymnast each time the site picks for you.
                            Stats come back when the draft ends. You can still open the Gymnast stats page during the draft, so you’re on the honor system. No peeking.
                        </p>
                    )
                },
                ...(LIVE_DRAFTS
                    ? [
                          {
                              q: 'What if I miss the live draft?',
                              a: (
                                  <>
                                      <p>
                                          Make a draft list before it starts. When your time runs out, the site picks the top gymnast left on your list. If you know you can’t be
                                          there, turn on <strong>Autopick when my turn starts</strong> on your league’s Draft tab. During the draft, you’ll find it above your draft list. On phones, it’s also in the ••• menu. The site then picks as soon as each of your turns starts, without waiting for your time to run out. If you miss two turns in a row, autopick turns on for you and stays on until you turn it off.
                                      </p>
                                      <p>
                                          If your league has its own Discord channel, the bot reminds everyone there before the draft and links to your draft list. The reminder comes 1 hour before, or 10 minutes before if the league was announced that same day.
                                      </p>
                                      <p>
                                          The league host can also have the bot post everyone’s picks there after every round, without pinging anyone. It’s off unless the league host turns it on before the draft, in League settings on the <strong>Draft</strong> tab.
                                      </p>
                                      <p>If nobody is in the room, the draft pauses until a player comes back and resumes it.</p>
                                  </>
                              )
                          },
                          {
                              q: 'What does “every team has one of each” mean?',
                              id: 'one-of-each',
                              also: 'theme draft themes senior transfer all-arounder freshman former elite',
                              a: (
                                  <>
                                      <p>
                                          The league host picks up to 8 kinds of gymnast, like a senior, a transfer and an all-arounder. Every team has to draft one of each, in any round. The rest of your team can be anyone. Hosts choose it under <strong>Limits</strong> when they create the league, and can change it until the draft starts. It doesn’t work with wheelie drafts, leagues for only some types of gymnasts, like freshmen, one gymnast per school or leftover leagues.
                                      </p>
                                      <p>
                                          One gymnast fills one spot. A senior who transferred counts as your senior or your transfer, and the site moves gymnasts around to fill as many spots as it can.
                                      </p>
                                      <p>
                                          If you have 3 picks left and still need 3 kinds, each pick has to fill one. Nobody can take the last transfers while other teams still need one: those gymnasts say “Held”. If nobody who fits is left, you can pick anyone.
                                      </p>
                                      <p>
                                          All-arounders and 3-eventers are gymnasts with a score on that many events last season, so freshmen don’t count. Who counts as what is set when the draft starts. Anyone who’s injured then, or gets injured later, counts as injured for the rest of the season.
                                      </p>
                                      <p>Waivers and trades have to leave your team with one of each too. If you drop your only transfer, you need another one, unless there are none left in the draft pool.</p>
                                  </>
                              )
                          },
                          {
                              q: 'How does a wheelie draft work?',
                              id: 'wheelie',
                              also: 'wheel spin random wheel of names',
                              a: (
                                  <>
                                      <p>
                                          The league host chooses the wheel when creating a live or slow draft league, and can change it on the Draft tab until the draft starts. A <strong>school wheel</strong> gives you a school, and you pick any gymnast who’s left there. A{' '}
                                          <strong>gymnast wheel</strong> gives you a gymnast, and she joins your team. A <strong>theme wheel</strong> gives you a theme, like seniors or transfers, and you pick anyone who fits it. Every team gets each theme once, in its own random order, so nobody spins for their last one. League hosts turn the theme wheel on when creating the league, or in League settings.
                                      </p>
                                      <p>
                                          Only gymnasts in your league’s draft pool are on the wheel. A new wheelie league starts with Division I. The league host can choose others, like just the Big Ten, until the draft starts.
                                      </p>
                                      <p>
                                          On your turn, hold the button to turn the wheel, and let go to send it off. Your timing picks a spot, and then luck moves it up to 20 places either way, or fewer on a small wheel. You can aim for one school, but it rarely works. The order is shuffled at every spin, so every school or gymnast has the same chance until you press. It lets go by itself after 8 seconds, and holding doesn’t use up your time. If you’d rather keep the wheel still, tick <strong>Less motion</strong> under it.
                                      </p>
                                      <p>
                                          When the wheel lands on a school, you can pick anyone left there, including gymnasts who are injured or sat out {AVERAGES_SEASON}. Sitting out means she was on a college roster but has no scores. The wheel skips a school if those are the only gymnasts left, unless every school is like that. If your time runs out, the site picks someone healthy who competed, or a healthy freshman, if it can.
                                      </p>
                                      <p>
                                          A gymnast wheel leaves out injured gymnasts and anyone who sat out {AVERAGES_SEASON}. Healthy freshmen stay in. The site checks this at every spin, so in a slow draft a gymnast can drop out or come back. The league host can let them in on the Draft tab until the draft starts. Gymnasts out for the season still stay off the wheel unless nobody else is left.
                                      </p>
                                      <p>
                                          You get one spin each turn. If your time runs out, the site spins for you. On a school wheel, it then picks the top gymnast from that school on your draft list. If your list has nobody from there, the site chooses someone from that school for you.
                                      </p>
                                      <p>
                                          If you don’t want to spin yourself, turn on <strong>Spin for me when my turn starts</strong> on a gymnast wheel, or <strong>Autopick when my turn starts</strong> on the others. It’s on the Draft tab and in the draft room. The site then spins as soon as each of your turns starts, or within about a minute in a slow draft. You can turn it off anytime, but a spin that already happened stays.
                                      </p>
                                  </>
                              )
                          },
                          {
                              q: 'Can people watch our draft?',
                              also: 'spec spectate spectator mode viewers link',
                              a: (
                                  <p>
                                      Only if your league host creates a <strong>spec link</strong> from the More menu, the Draft tab or the draft room. Any Gymcord member with the link can then watch, even if they aren’t in the league. They see the draft board, the draft
                                      pool and every team. They can’t pick, and they never see draft lists or who’s on autopick. The league host can turn the link off anytime.
                                  </p>
                              )
                          },
                          {
                              q: 'When does a slow draft start?',
                              a: (
                                  <p>
                                      When the league is full. The league host can set a time, or let it start {NOTICE} minutes after the last spot is taken. If there are open spots at the set time, it waits for them too. The league host can start it sooner with the teams that are in, as long as there are at least 2.
                                  </p>
                              )
                          },
                          {
                              q: 'How long do I get to pick in a slow draft?',
                              a: (
                                  <>
                                      <p>
                                          Up to {turnLength(LONGEST_TURN)}, unless your league host sets a shorter limit. They can go down to {turnLength(SHORTEST_TURN)} and change it during the draft. Pick as fast as you can, so your league finishes on time. The league host can also let the site decide: it divides the time left before Week 1 by the picks left, and the limit goes up for later picks when people pick quickly.
                                      </p>
                                      <p>
                                          The bot reminds you halfway through your turn. If your time runs out, the site picks the top gymnast left on your draft list. If you’d rather not wait, turn on <strong>Autopick when my turn starts</strong>, and the site picks within about a minute of your turn starting. After three missed turns in a row, autopick turns on until you turn it off. The clock runs day and night, so keep your draft list up to date before you go to sleep.
                                      </p>
                                      <p>
                                          Once a day, the bot says how quickly picks have to go to finish in time. If the draft isn’t done by {formatLock(autodraftDeadline(season.season))}, the site makes the rest of the picks from your draft lists. In a gymnast wheel draft, it spins for you.
                                      </p>
                                  </>
                              )
                          }
                      ]
                    : []),
                {
                    q: 'Can we draft before the league is full?',
                    a: (
                        <>
                            <p>
                                Yes. Only the teams that have joined get picks, and empty spots are skipped. An autodraft runs by itself at its set time with whoever is in the league.
                                {LIVE_DRAFTS && (
                                    <>
                                        {' '}
                                        A live draft only starts when the league host taps <strong>Start draft</strong>. The host can wait for someone who’s late, or start early.
                                    </>
                                )}
                            </p>
                            <p>
                                Nobody can join or leave during the draft. If there’s still room afterward, new players can join, but they start with an empty roster. They can fill it from the draft pool until
                                Week 1 locks, unless the league has no trades.
                            </p>
                        </>
                    )
                }
            ]
        },
        {
            title: 'Lineups',
            items: [
                {
                    q: 'When do lineups lock?',
                    also: 'deadline time',
                    a: (
                        <p>
                            Every {lock.day} at {lock.time}. Week 1 locks {formatLock(week1)}. Once a week locks, you can’t change it, and you can see everyone else’s lineup.
                            The bot also posts a reminder in #fantasy on Discord every Thursday at 6 PM ET during the season.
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
                    also: 'forgot inactive missed kicked autofill empty',
                    a: (
                        <>
                            <p>
                                In a Solo league, a week with no lineup scores 0, though your lowest week is dropped. Lineups don’t carry over by themselves, so set one early and use <strong>Copy to later weeks</strong>, behind the three dots on
                                Lineups. You can still change each week until it locks.
                            </p>
                            <p>
                                In the last 2 days before a week locks, the Leaderboard marks every team with nobody up yet, so anyone in your league can give a friendly
                                reminder. They can’t see who’s in a lineup until it locks, and putting up even one gymnast takes the mark away.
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
                            <p>No. Every league works like this:</p>
                            <ul>
                                <li><strong>Your league’s first week is practice.</strong> You see your score, but it doesn’t go toward your season total.</li>
                                <li>
                                    <strong>Your lowest week is dropped.</strong> The practice week isn’t part of this, and dropping starts once two more weeks have ended. In a Solo league, a week you missed counts as a 0, so it can be the one dropped.
                                </li>
                            </ul>
                        </>
                    )
                },
                {
                    q: 'What if a gymnast doesn’t compete, or competes twice?',
                    also: 'scratched bye',
                    a: (
                        <p>
                            If she doesn’t compete, she scores 0. That only hurts if you don’t have enough other scores to count. If she has two meets in one week, her better
                            score on each event is used.
                        </p>
                    )
                },
                {
                    q: 'When do scores show up?',
                    also: 'rtn missing late',
                    a: (
                        <p>
                            Usually the evening of the meet or overnight. Until then, Lineups says “Not in yet”. Scores come from Road to Nationals, so a score has to be there first. If it’s corrected there later,
                            your total can change too.
                        </p>
                    )
                },
                {
                    q: 'Which meets count?',
                    also: 'playoffs postseason',
                    a: (
                        <p>
                            Every meet after Week 1 locks, through the conference championships. Earlier meets, regionals and nationals don’t count. The first week is only practice. Each week runs from one lock to the next.
                        </p>
                    )
                },
                {
                    q: 'What happens if teams tie?',
                    also: 'tied tiebreaker',
                    a: <p>The team with more weekly wins ranks higher (a practice week isn’t a win). If that’s even too, it’s the team with the better score in the latest week.</p>
                }
            ]
        },
        {
            title: 'Changing your team',
            items: [
                {
                    q: 'Can I change my team after the draft?',
                    also: 'trade swap add drop remove roster another',
                    a: (
                        <>
                            <p>
                                If your league drafted on this site, rosters lock right after the draft. Until Week 1 locks, you can only ask your league host to replace an injured gymnast, if your league has injury trades or host-approved trades. If you drafted somewhere else, you can add and remove gymnasts yourself on the Draft tab until Week 1 locks, unless your league host fills open spots with placeholders.
                            </p>
                            <p>After Week 1 locks, it depends on your league. A league can use the waiver wire, host-approved trades or both. Some leagues with only the waiver wire allow injury trades too. League info, in your league’s menu, says what yours does.</p>
                            <ul>
                                <li><strong>Waiver wire:</strong> you list the gymnasts you want from the draft pool, which is everyone your league can draft who’s not on a team.</li>
                                <li><strong>Host-approved trades:</strong> you ask the league host to swap one of your gymnasts for someone in the draft pool.</li>
                                <li><strong>Injury trades:</strong> in a waiver league, you ask the league host to replace an injured gymnast without waiting for waivers. Host-approved trades always include these.</li>
                                <li><strong>No trades:</strong> you keep the same team all season.</li>
                            </ul>
                            <p>In a Duel league with trades, partners can also swap gymnasts with each other, unless the league host turns that off.</p>
                            <p>
                                All other trade requests open when Week 1 locks. Waivers start in the week your league host picked: if that’s Week 3, you can start your trade list when Week 2 locks.
                            </p>
                        </>
                    )
                },
                {
                    q: 'Can Duel teams swap gymnasts with each other?',
                    also: 'trade pair duo',
                    a: (
                        <>
                            <p>
                                Partners can, unless your league has no trades or the league host turns partner swaps off in League settings, under Trades. Open the Partner tab on Trades, pick who you want and who you’re sending back, and tell your partner to look there. Nobody moves until they say yes.
                            </p>
                            <p>
                                It’s one gymnast for one, and one swap a week for each pair. If your partner says no, you can ask again. If they don’t answer before the next lock, the swap is off.
                            </p>
                            <p>
                                Swaps start once Week 1 locks. A gymnast who joined either team this week has to wait for the next lock. Weeks that have already locked don’t change.
                            </p>
                        </>
                    )
                },
                {
                    id: 'waivers',
                    q: 'How do waiver wire trades work?',
                    also: 'waivers claim claims list priority order first snake rotating reverse rank standings',
                    a: (
                        <>
                            <p>
                                On Trades, pick the gymnasts you want and who you’d drop for them. The site lists every trade that could happen, and you put the ones you want most first. If your roster
                                has room, you don’t have to drop anyone.
                            </p>
                            <p>
                                Trade lists are settled once a week, at 11:59 PM Eastern time on the day your league host chose, or earlier if the host runs them. Each team gets one trade per round.
                            </p>
                            <p>Your league host chooses who goes first each week, and League info shows which one your league uses:</p>
                            <ul>
                                {WAIVER_FIRST_OPTIONS.map((o) => (
                                    <li key={o.value}>
                                        <b>{o.name}.</b> {o.how}
                                    </li>
                                ))}
                            </ul>
                            <p>Other teams can’t see your list. Your league host can see how many trades are on it, but not who they’re for.</p>
                        </>
                    )
                },
                {
                    id: 'wheelie-trades',
                    q: 'How do trades work in a wheelie league?',
                    also: 'wheel spin replacement',
                    a: (
                        <>
                            <p>
                                If your league drafted with a <strong>school wheel</strong>, nobody spins for trades. A new gymnast has to come from the same school as the one she replaces. If nobody from there is left, you can add anyone. An open spot goes by the school of whoever left it.
                            </p>
                            <p>
                                If it drafted with a <strong>gymnast wheel</strong>, you pick who you’d drop on Trades, then spin for the gymnast who takes her place, by holding the button and letting go. <strong>You have to keep who you spin.</strong> The trade goes through when waivers run, or when your league host approves it. You never have to spin.
                            </p>
                            <p>
                                Each team gets one spin per waiver run, or one a week if the league only has host-approved trades. If your league has both, they share the same spin. You can’t change who you’d drop after you spin, and only you can see what you spun, unless your league host has to approve it. If the host says no, your team stays the same until your next spin. If she joins another team or leaves her school first, you can spin again.
                            </p>
                            <p>If your league drafted here and allows injury trades, you can spin to replace an injured gymnast as soon as the draft is done. The host approves it, and that spin lasts until Week 1 locks.</p>
                            <p>If your league drafted somewhere else, the league host can choose one of these in League settings, under Trades. Leagues that drafted here with a wheel have it already.</p>
                            <p>Leagues with themes don’t spin for trades. A new gymnast has to fit the same theme as the one she replaces.</p>
                        </>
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
                            Take her out of any week that hasn’t locked. To replace her, add someone on the waiver wire or ask your league host for a swap, whichever your league allows. Injury
                            icons are updated by hand, so they can be behind the news.
                        </p>
                    )
                },
                {
                    id: 'injury-draft',
                    q: 'How does the preseason injury draft work?',
                    also: 'injured replace second draft december',
                    a: (
                        <>
                            <p>
                                It’s new for the 2028 season. After your league has drafted, from December 15 until Week 1 locks, your league host can open an injury draft on Trades. They choose who can be dropped (short term injuries, long term injuries, gymnasts they add by name, or a mix) and when it
                                runs. The whole league sees that list.
                            </p>
                            <p>
                                Until it runs, put together a private trade list: who you want from the draft pool, and which injured gymnast you’d drop for them. Add a few backups in case another team gets your first choice. Last in
                                round 1 of your draft goes first, unless the host changes the order, and the order flips every round.
                            </p>
                            <p>
                                You never have to replace anyone. If a trade doesn’t go through, you keep your gymnast. If it does, the gymnast you dropped can’t come back to your team that season. While it’s open, nobody can add or drop
                                gymnasts any other way.
                            </p>
                        </>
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
                            Choose <strong>Create a league</strong> from the menu at the top. You pick the draft, the scoring and how teams can change, and check it all on the last page. Then send your players the invite link. You can
                            host without playing. If you don’t have all your players yet, the bot can post your league in the Gymcord Discord. It writes the post from your answers, and you see it before it goes up. To post it later, go to League info. Any league host can do this.
                            Never hosted before? See <a href="https://gymcorddiscord.github.io/host/" target="_blank" rel="noopener noreferrer">what hosts do</a>.
                        </p>
                    )
                },
                {
                    q: 'What types of leagues can I run?',
                    also: 'roster size',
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
                                <li><strong>Calm:</strong> 20 gymnasts, 12 up, 5 count.</li>
                                <li><strong>Florida:</strong> 20 gymnasts, 15 up, 5 count.</li>
                            </ul>
                            <p>
                                Next, choose {LIVE_DRAFTS ? 'an autodraft, a live draft, a slow draft or a draft in your own Google Sheet' : 'an autodraft or a draft in your own Google Sheet'}. If you already drafted, you can say that too.
                            </p>
                            <p>
                                After the draft, teams can change through a waiver wire, host-approved trades, both, or not at all. With only the waiver wire, you can also allow injury trades. If you use waivers, you pick the day they run, Monday to Thursday Eastern time, and the week they start.
                            </p>
                            <p>You can also limit the draft: the types of gymnasts you pick, like freshmen, transfers or gymnasts from Texas, the divisions, conferences and schools you pick, one gymnast per school on each team, or a mix of those. If you pick 5th years and transfers, players can draft both. If you add the SEC, players can only draft the ones on SEC teams. If you have your own list of gymnasts, paste their names.</p>
                            <p>The name and theme are filled in from the rules you picked, and you can change both. If you still need players, you can write a pitch that says why people should join. It goes in your Discord post.</p>
                            <p>In a leftover league, nobody can draft or add a gymnast who’s on one of their other teams, so everyone has their own draft pool. If you add her to another team later, you keep her on both.</p>
                            <p>If you also drafted on another site or in a spreadsheet, you can paste those gymnasts on the Draft tab to hide them from your own draft pool. You can change that list until the draft starts. Other players can’t see it, and the site can’t check it. It’s only for the draft, so you can still add those gymnasts to your team later. If your league changes and your list would leave you too few to pick from, the draft goes ahead without it.</p>
                            <p>
                                The first week is practice and each team’s lowest week is dropped. Every league works this way, and you can’t change it.
                            </p>
                        </>
                    )
                },
                {
                    q: 'Can I remove a team, or hand my league to someone else?',
                    also: 'rename change name kick delete',
                    a: (
                        <p>
                            Yes. On League info, tap <strong>Manage</strong> beside a team to rename it, remove it, or make that player the league host. A team removed after the draft keeps its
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
                    // Not built yet (planned for early January 2027). Reword as available when it ships.
                    q: 'Can I start a league after the season begins?',
                    also: 'late',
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
                                Versus and Duel need an even number of teams, and Versus needs the same number on each side. If the numbers are off, the draft waits, but only until 12 hours before Week 1 locks. After that it goes ahead anyway. You can move people, or change
                                the format, until Week 1 locks.
                            </p>
                        </>
                    )
                },
                {
                    q: 'How do I change how many teams can join?',
                    also: 'team limit league size full spots players',
                    a: (
                        <p>
                            Go to League settings, then Basics, and change <strong>Teams in the league</strong>. You can have up to 50 teams, but you can’t go below the number that have already joined. Versus and Duel leagues need an even number.
                        </p>
                    )
                },
                {
                    q: 'Can I change the rules later?',
                    a: (
                        <>
                            <p>Most of them, in League settings. These have a cutoff:</p>
                            <ul>
                                <li>The kind of draft is set when you create the league.</li>
                                <li>Hard mode, aliases and draft limits, like freshmen only, are set once the draft starts.</li>
                                <li>The format (Solo, Versus or Duel) is set once Week 1 locks.</li>
                            </ul>
                            <p>
                                New Up and Count numbers never change weeks that have already locked. The practice week and dropped lowest week can’t change in any league. On the Trades page,
                                your players can open History to see what you changed.
                            </p>
                        </>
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
                            change your lineup. The site is run by volunteers, and no website can promise perfect security. If something looks off, use <strong>Send feedback</strong> at the bottom of
                            any page.
                        </p>
                    )
                },
                {
                    q: 'Is my data private?',
                    also: 'delete account',
                    a: (
                        <>
                            <p>Some of it. Other players can’t see your email address, your draft list, your trade list before waivers run, or your lineup before it locks.</p>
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
                            For your league’s rules or a roster mistake, ask your league host. For a wrong score or a problem with the site, use <strong>Send feedback</strong> at the bottom of any page
                            and say which league and gymnast it’s about. You need to be logged in to send it.
                        </p>
                    )
                }
            ]
        }
    ];
}
