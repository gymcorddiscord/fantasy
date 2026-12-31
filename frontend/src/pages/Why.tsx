import { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { SignInWithDiscordButton } from 'gymcord-design-system';
import { useAuth } from '../lib/AuthContext';
import { LIVE_DRAFTS } from '../lib/liveDraft';
import { SLOW_DRAFT } from '../lib/slowDraft';
import { LoginHelp } from '../components/LoginHelp';

/**
 * #/why: what's good about Gymcord Fantasy. Say only what the site does today;
 * anything not built yet goes under "Coming soon" and moves up when it ships.
 *  - What other fantasy sites don't have comes first, ordinary features after.
 *  - Privacy and security lines must match the FAQ (lib/faq.tsx) and terms.html.
 *  - The Discord is private: no invite link, and don't suggest joining it.
 */

/** From Phosphor. The words beside each icon say the same thing. */
const ICONS = {
    noAds: 'M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm88,104a87.56,87.56,0,0,1-20.41,56.28L71.72,60.4A88,88,0,0,1,216,128ZM40,128A87.56,87.56,0,0,1,60.41,71.72L184.28,195.6A88,88,0,0,1,40,128Z',
    noSelling: 'M216,40H40A16,16,0,0,0,24,56V208a8,8,0,0,0,11.58,7.15L64,200.94l28.42,14.21a8,8,0,0,0,7.16,0L128,200.94l28.42,14.21a8,8,0,0,0,7.16,0L192,200.94l28.42,14.21A8,8,0,0,0,232,208V56A16,16,0,0,0,216,40Zm0,155.06-20.42-10.22a8,8,0,0,0-7.16,0L160,199.06l-28.42-14.22a8,8,0,0,0-7.16,0L96,199.06,67.58,184.84a8,8,0,0,0-7.16,0L40,195.06V56H216ZM98.34,138.34,116.69,120,98.34,101.66a8,8,0,0,1,11.32-11.32L128,108.69l18.34-18.35a8,8,0,0,1,11.32,11.32L139.31,120l18.35,18.34a8,8,0,0,1-11.32,11.32L128,131.31l-18.34,18.35a8,8,0,0,1-11.32-11.32Z',
    privateSite: 'M53.92,34.62A8,8,0,1,0,42.08,45.38L61.32,66.55C25,88.84,9.38,123.2,8.69,124.76a8,8,0,0,0,0,6.5c.35.79,8.82,19.57,27.65,38.4C61.43,194.74,93.12,208,128,208a127.11,127.11,0,0,0,52.07-10.83l22,24.21a8,8,0,1,0,11.84-10.76Zm47.33,75.84,41.67,45.85a32,32,0,0,1-41.67-45.85ZM128,192c-30.78,0-57.67-11.19-79.93-33.25A133.16,133.16,0,0,1,25,128c4.69-8.79,19.66-33.39,47.35-49.38l18,19.75a48,48,0,0,0,63.66,70l14.73,16.2A112,112,0,0,1,128,192Zm6-95.43a8,8,0,0,1,3-15.72,48.16,48.16,0,0,1,38.77,42.64,8,8,0,0,1-7.22,8.71,6.39,6.39,0,0,1-.75,0,8,8,0,0,1-8-7.26A32.09,32.09,0,0,0,134,96.57Zm113.28,34.69c-.42.94-10.55,23.37-33.36,43.8a8,8,0,1,1-10.67-11.92A132.77,132.77,0,0,0,231.05,128a133.15,133.15,0,0,0-23.12-30.77C185.67,75.19,158.78,64,128,64a118.37,118.37,0,0,0-19.36,1.57A8,8,0,1,1,106,49.79,134,134,0,0,1,128,48c34.88,0,66.57,13.26,91.66,38.35,18.83,18.83,27.3,37.62,27.65,38.41A8,8,0,0,1,247.31,131.26Z',
    secure: 'M208,40H48A16,16,0,0,0,32,56v56c0,52.72,25.52,84.67,46.93,102.19,23.06,18.86,46,25.26,47,25.53a8,8,0,0,0,4.2,0c1-.27,23.91-6.67,47-25.53C198.48,196.67,224,164.72,224,112V56A16,16,0,0,0,208,40Zm0,72c0,37.07-13.66,67.16-40.6,89.42A129.3,129.3,0,0,1,128,223.62a128.25,128.25,0,0,1-38.92-21.81C61.82,179.51,48,149.3,48,112l0-56,160,0ZM82.34,141.66a8,8,0,0,1,11.32-11.32L112,148.69l50.34-50.35a8,8,0,0,1,11.32,11.32l-56,56a8,8,0,0,1-11.32,0Z',
    community: 'M244.8,150.4a8,8,0,0,1-11.2-1.6A51.6,51.6,0,0,0,192,128a8,8,0,0,1-7.37-4.89,8,8,0,0,1,0-6.22A8,8,0,0,1,192,112a24,24,0,1,0-23.24-30,8,8,0,1,1-15.5-4A40,40,0,1,1,219,117.51a67.94,67.94,0,0,1,27.43,21.68A8,8,0,0,1,244.8,150.4ZM190.92,212a8,8,0,1,1-13.84,8,57,57,0,0,0-98.16,0,8,8,0,1,1-13.84-8,72.06,72.06,0,0,1,33.74-29.92,48,48,0,1,1,58.36,0A72.06,72.06,0,0,1,190.92,212ZM128,176a32,32,0,1,0-32-32A32,32,0,0,0,128,176ZM72,120a8,8,0,0,0-8-8A24,24,0,1,1,87.24,82a8,8,0,1,0,15.5-4A40,40,0,1,0,37,117.51,67.94,67.94,0,0,0,9.6,139.19a8,8,0,1,0,12.8,9.61A51.6,51.6,0,0,1,64,128,8,8,0,0,0,72,120Z',
    feedback: 'M168,112a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h64A8,8,0,0,1,168,112Zm-8,24H96a8,8,0,0,0,0,16h64a8,8,0,0,0,0-16Zm72-8A104,104,0,0,1,79.12,219.82L45.07,231.17a16,16,0,0,1-20.24-20.24l11.35-34.05A104,104,0,1,1,232,128Zm-16,0A88,88,0,1,0,51.81,172.06a8,8,0,0,1,.66,6.54L40,216,77.4,203.53a7.85,7.85,0,0,1,2.53-.42,8,8,0,0,1,4,1.08A88,88,0,0,0,216,128Z',
    calm: 'M248,124a56.11,56.11,0,0,0-32-50.61V72a48,48,0,0,0-88-26.49A48,48,0,0,0,40,72v1.39a56,56,0,0,0,0,101.2V176a48,48,0,0,0,88,26.49A48,48,0,0,0,216,176v-1.41A56.09,56.09,0,0,0,248,124ZM88,208a32,32,0,0,1-31.81-28.56A55.87,55.87,0,0,0,64,180h8a8,8,0,0,0,0-16H64A40,40,0,0,1,50.67,86.27,8,8,0,0,0,56,78.73V72a32,32,0,0,1,64,0v68.26A47.8,47.8,0,0,0,88,128a8,8,0,0,0,0,16,32,32,0,0,1,0,64Zm104-44h-8a8,8,0,0,0,0,16h8a55.87,55.87,0,0,0,7.81-.56A32,32,0,1,1,168,144a8,8,0,0,0,0-16,47.8,47.8,0,0,0-32,12.26V72a32,32,0,0,1,64,0v6.73a8,8,0,0,0,5.33,7.54A40,40,0,0,1,192,164Zm16-52a8,8,0,0,1-8,8h-4a36,36,0,0,1-36-36V80a8,8,0,0,1,16,0v4a20,20,0,0,0,20,20h4A8,8,0,0,1,208,112ZM60,120H56a8,8,0,0,1,0-16h4A20,20,0,0,0,80,84V80a8,8,0,0,1,16,0v4A36,36,0,0,1,60,120Z',
    accessible: 'M160,40a32,32,0,1,0-32,32A32,32,0,0,0,160,40ZM128,56a16,16,0,1,1,16-16A16,16,0,0,1,128,56ZM231.5,87.71A19.62,19.62,0,0,0,212,72H44a20,20,0,0,0-8.38,38.16l.13,0,50.75,22.35-21,79.72A20,20,0,0,0,102,228.8l26-44.87,26,44.87a20,20,0,0,0,36.4-16.52l-21-79.72,50.75-22.35.13,0A19.64,19.64,0,0,0,231.5,87.71Zm-17.8,7.9-56.93,25.06a8,8,0,0,0-4.51,9.36L175.13,217a7,7,0,0,0,.49,1.35,4,4,0,0,1-5,5.45,4,4,0,0,1-2.25-2.07,6.31,6.31,0,0,0-.34-.63L134.92,164a8,8,0,0,0-13.84,0L88,221.05a6.31,6.31,0,0,0-.34.63,4,4,0,0,1-2.25,2.07,4,4,0,0,1-5-5.45,7,7,0,0,0,.49-1.35L103.74,130a8,8,0,0,0-4.51-9.36L42.3,95.61A4,4,0,0,1,44,88H212a4,4,0,0,1,1.73,7.61Z',
    live: 'M128,40a96,96,0,1,0,96,96A96.11,96.11,0,0,0,128,40Zm0,176a80,80,0,1,1,80-80A80.09,80.09,0,0,1,128,216ZM173.66,90.34a8,8,0,0,1,0,11.32l-40,40a8,8,0,0,1-11.32-11.32l40-40A8,8,0,0,1,173.66,90.34ZM96,16a8,8,0,0,1,8-8h48a8,8,0,0,1,0,16H104A8,8,0,0,1,96,16Z',
    auto: 'M224,128a8,8,0,0,1-8,8H104a8,8,0,0,1,0-16H216A8,8,0,0,1,224,128ZM104,72H216a8,8,0,0,0,0-16H104a8,8,0,0,0,0,16ZM216,184H104a8,8,0,0,0,0,16H216a8,8,0,0,0,0-16ZM43.58,55.16,48,52.94V104a8,8,0,0,0,16,0V40a8,8,0,0,0-11.58-7.16l-16,8a8,8,0,0,0,7.16,14.32ZM79.77,156.72a23.73,23.73,0,0,0-9.6-15.95,24.86,24.86,0,0,0-34.11,4.7,23.63,23.63,0,0,0-3.57,6.46,8,8,0,1,0,15,5.47,7.84,7.84,0,0,1,1.18-2.13,8.76,8.76,0,0,1,12-1.59A7.91,7.91,0,0,1,63.93,159a7.64,7.64,0,0,1-1.57,5.78,1,1,0,0,0-.08.11L33.59,203.21A8,8,0,0,0,40,216H72a8,8,0,0,0,0-16H56l19.08-25.53A23.47,23.47,0,0,0,79.77,156.72Z',
    elsewhere: 'M224,48V152a16,16,0,0,1-16,16H99.31l10.35,10.34a8,8,0,0,1-11.32,11.32l-24-24a8,8,0,0,1,0-11.32l24-24a8,8,0,0,1,11.32,11.32L99.31,152H208V48H96v8a8,8,0,0,1-16,0V48A16,16,0,0,1,96,32H208A16,16,0,0,1,224,48ZM168,192a8,8,0,0,0-8,8v8H48V104H156.69l-10.35,10.34a8,8,0,0,0,11.32,11.32l24-24a8,8,0,0,0,0-11.32l-24-24a8,8,0,0,0-11.32,11.32L156.69,88H48a16,16,0,0,0-16,16V208a16,16,0,0,0,16,16H160a16,16,0,0,0,16-16v-8A8,8,0,0,0,168,192Z',
    rules: 'M40,88H73a32,32,0,0,0,62,0h81a8,8,0,0,0,0-16H135a32,32,0,0,0-62,0H40a8,8,0,0,0,0,16Zm64-24A16,16,0,1,1,88,80,16,16,0,0,1,104,64ZM216,168H199a32,32,0,0,0-62,0H40a8,8,0,0,0,0,16h97a32,32,0,0,0,62,0h17a8,8,0,0,0,0-16Zm-48,24a16,16,0,1,1,16-16A16,16,0,0,1,168,192Z',
    announce: 'M248,120a48.05,48.05,0,0,0-48-48H160.2c-2.91-.17-53.62-3.74-101.91-44.24A16,16,0,0,0,32,40V200a16,16,0,0,0,26.29,12.25c37.77-31.68,77-40.76,93.71-43.3v31.72A16,16,0,0,0,159.12,214l11,7.33A16,16,0,0,0,194.5,212l11.77-44.36A48.07,48.07,0,0,0,248,120ZM48,199.93V40h0c42.81,35.91,86.63,45,104,47.24v65.48C134.65,155,90.84,164.07,48,199.93Zm131,8,0,.11-11-7.33V168h21.6ZM200,152H168V88h32a32,32,0,1,1,0,64Z',
    phone: 'M176,16H80A24,24,0,0,0,56,40V216a24,24,0,0,0,24,24h96a24,24,0,0,0,24-24V40A24,24,0,0,0,176,16ZM72,64H184V192H72Zm8-32h96a8,8,0,0,1,8,8v8H72V40A8,8,0,0,1,80,32Zm96,192H80a8,8,0,0,1-8-8v-8H184v8A8,8,0,0,1,176,224Z',
    versus: 'M216,32H152a8,8,0,0,0-6.34,3.12l-64,83.21L72,108.69a16,16,0,0,0-22.64,0l-12.69,12.7a16,16,0,0,0,0,22.63l20,20-28,28a16,16,0,0,0,0,22.63l12.69,12.68a16,16,0,0,0,22.62,0l28-28,20,20a16,16,0,0,0,22.64,0l12.69-12.7a16,16,0,0,0,0-22.63l-9.64-9.64,83.21-64A8,8,0,0,0,224,104V40A8,8,0,0,0,216,32ZM52.69,216,40,203.32l28-28L80.68,188Zm70.61-8L48,132.71,60.7,120,136,195.31ZM208,100.06l-81.74,62.88L115.32,152l50.34-50.34a8,8,0,0,0-11.32-11.31L104,140.68,93.07,129.74,155.94,48H208Z',
    late: 'M208,32H184V24a8,8,0,0,0-16,0v8H88V24a8,8,0,0,0-16,0v8H48A16,16,0,0,0,32,48V208a16,16,0,0,0,16,16H208a16,16,0,0,0,16-16V48A16,16,0,0,0,208,32ZM72,48v8a8,8,0,0,0,16,0V48h80v8a8,8,0,0,0,16,0V48h24V80H48V48ZM208,208H48V96H208V208Zm-48-56a8,8,0,0,1-8,8H136v16a8,8,0,0,1-16,0V160H104a8,8,0,0,1,0-16h16V128a8,8,0,0,1,16,0v16h16A8,8,0,0,1,160,152Z',
};

type Reason = {
    icon: keyof typeof ICONS;
    title: string;
    text: ReactNode;
};

const SECTIONS: { title: string; items: Reason[] }[] = [
    {
        title: 'Comfortable to use',
        items: [
            {
                icon: 'calm',
                title: 'Designed to be neuro-inclusive',
                text: 'Minimalist design, with color saved for what needs your attention. Words are plain, and setup goes one step at a time.',
            },
            {
                icon: 'accessible',
                title: 'Designed to be accessible',
                text: 'Text is easy to read in light and dark mode.',
            },
            {
                icon: 'phone',
                title: 'Phone, tablet or computer',
                text: (
                    <>
                        Pages fit any screen size. You can also <Link to="/add-to-phone">add it to your phone</Link> like an app.
                    </>
                ),
            },
        ],
    },
    {
        title: 'Made by the community',
        items: [
            {
                icon: 'community',
                title: 'Community driven',
                text: (
                    <>
                        Volunteers run it, and Gymcord members help with rosters, injuries, logos and testing. <Link to="/credits">See who helped</Link>.
                    </>
                ),
            },
            {
                icon: 'feedback',
                title: 'Talk to the team directly',
                text: (
                    <>
                        <Link to="/feedback">Send feedback</Link> from any page. It goes straight to the people who build the site, so we can start on a fix right away.
                    </>
                ),
            },
        ],
    },
    {
        title: 'Private and secure',
        items: [
            { icon: 'noAds', title: 'No ads', text: 'It’s free to play, and there’s nothing to buy.' },
            {
                icon: 'noSelling',
                title: 'We don’t sell your data',
                text: (
                    <>
                        We don’t share it with advertisers either.{' '}
                        <a href="https://gymcorddiscord.github.io/gymcord-home/terms.html" target="_blank" rel="noopener noreferrer">
                            Terms &amp; Privacy
                        </a>{' '}
                        says what we store.
                    </>
                ),
            },
            {
                icon: 'privateSite',
                title: 'Private',
                text: 'Only Gymcord members can play. Other players can’t see your email address, your draft list, or your lineup before it locks.',
            },
            {
                icon: 'secure',
                title: 'Secure',
                text: 'You log in through Discord, so we never see your password. Other players can’t change your lineup.',
            },
        ],
    },
    {
        title: 'Fits your league',
        items: [
            {
                icon: 'auto',
                title: 'Autodraft',
                text: 'Rank the gymnasts you want whenever you have time. The site drafts every team from those lists.',
            },
            ...(LIVE_DRAFTS
                ? [
                      {
                          icon: 'live' as const,
                          title: 'Live draft',
                          text: 'Take turns picking on a clock. You can practice first, and autopick covers for you if you can’t be there.',
                      },
                      {
                          icon: 'live' as const,
                          title: 'Slow draft',
                          text: `No time when everyone is free? ${SLOW_DRAFT}`,
                      },
                      {
                          icon: 'live' as const,
                          title: 'Wheelie draft',
                          text: 'Let a wheel decide. Spin it for a school or a theme to pick from, or for a gymnast, in a live or slow draft.',
                      },
                      {
                          icon: 'live' as const,
                          title: 'Every team has one of each',
                          text: 'Give everyone the same shopping list, like a senior, a transfer and an all-arounder. Teams can fill it in any round.',
                      },
                  ]
                : []),
            {
                icon: 'live',
                title: 'Theme rounds',
                text: 'Pick a theme for each round, like SEC seniors or just transfers. Or let a wheel pick the themes, one for each round or one for every turn.',
            },
            {
                icon: 'elsewhere',
                title: 'Draft somewhere else',
                text: 'Draft on Discord or anywhere you like, then add your teams here.',
            },
            {
                icon: 'rules',
                title: 'Your league, your rules',
                text: 'Hosts choose the team size, how many scores count, and whether to use waivers, host-approved trades, both or neither.',
            },
            {
                icon: 'versus',
                title: 'Versus and Duel leagues',
                text: 'In Versus, half the league plays against the other half. In Duel, you and a partner add your scores together.',
            },
            {
                icon: 'announce',
                title: 'Easy to announce',
                text: 'Any host can post their league in the Gymcord Discord. You see the post first, then the bot puts it up with a Join button.',
            },
        ],
    },
    {
        title: 'Coming soon',
        items: [
            {
                icon: 'late',
                title: 'Late starts',
                text: 'In January, you’ll be able to start a league after the season begins.',
            },
        ],
    },
];

export function Why() {
    const { user, outsider, loading, signInWithDiscord } = useAuth();
    return (
        <main className="page why">
            <h1 className="page-title">Why Gymcord Fantasy?</h1>
            <p className="page-subtitle">Fantasy gymnastics for gym fans, by gym fans. Free for Gymcord members.</p>

            {SECTIONS.map(({ title, items }) => (
                <section key={title} className="why__section">
                    <h2 className="section-title">{title}</h2>
                    <ul className="why__list">
                        {items.map((item) => (
                            <li key={item.title} className="why__item">
                                <svg width="24" height="24" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">
                                    <path d={ICONS[item.icon]} />
                                </svg>
                                <div>
                                    <h3>{item.title}</h3>
                                    <p>{item.text}</p>
                                </div>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}

            <div className="why__next">
                {!loading && !user && !outsider && (
                    <>
                        <SignInWithDiscordButton label="Log in with Discord" onClick={signInWithDiscord} className="landing-discord" />
                        <LoginHelp />
                    </>
                )}
                <p>
                    Want the details? Read the <Link to="/faq">FAQ</Link>. Thinking of running a league? See <a href="https://gymcorddiscord.github.io/host/" target="_blank" rel="noopener noreferrer">what hosts do</a>.
                </p>
            </div>
        </main>
    );
}
