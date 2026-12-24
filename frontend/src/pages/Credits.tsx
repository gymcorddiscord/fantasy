import { Link } from 'react-router-dom';
import { LIVE_DRAFTS } from '../lib/liveDraft';

type Credit = {
    name: string;
    role: string;
    license?: string;
    href?: string;
};

type CreditGroup = {
    title: string;
    items: Credit[];
};

/** One icon for each kind of help, from Phosphor. The words beside it say the same thing. */
const MEMBER_ICONS = {
    hosts: 'M232,64H208V48a8,8,0,0,0-8-8H56a8,8,0,0,0-8,8V64H24A16,16,0,0,0,8,80V96a40,40,0,0,0,40,40h3.65A80.13,80.13,0,0,0,120,191.61V216H96a8,8,0,0,0,0,16h64a8,8,0,0,0,0-16H136V191.58c31.94-3.23,58.44-25.64,68.08-55.58H208a40,40,0,0,0,40-40V80A16,16,0,0,0,232,64ZM48,120A24,24,0,0,1,24,96V80H48v32q0,4,.39,8Zm144-8.9c0,35.52-29,64.64-64,64.9a64,64,0,0,1-64-64V56H192ZM232,96a24,24,0,0,1-24,24h-.5a81.81,81.81,0,0,0,.5-8.9V80h24Z',
    logos: 'M216,40H72A16,16,0,0,0,56,56V72H40A16,16,0,0,0,24,88V200a16,16,0,0,0,16,16H184a16,16,0,0,0,16-16V184h16a16,16,0,0,0,16-16V56A16,16,0,0,0,216,40ZM72,56H216v62.75l-10.07-10.06a16,16,0,0,0-22.63,0l-20,20-44-44a16,16,0,0,0-22.62,0L72,109.37ZM184,200H40V88H56v80a16,16,0,0,0,16,16H184Zm32-32H72V132l36-36,49.66,49.66a8,8,0,0,0,11.31,0L194.63,120,216,141.38V168ZM160,84a12,12,0,1,1,12,12A12,12,0,0,1,160,84Z',
    design: 'M200.77,53.89A103.27,103.27,0,0,0,128,24h-1.07A104,104,0,0,0,24,128c0,43,26.58,79.06,69.36,94.17A32,32,0,0,0,136,192a16,16,0,0,1,16-16h46.21a31.81,31.81,0,0,0,31.2-24.88,104.43,104.43,0,0,0,2.59-24A103.28,103.28,0,0,0,200.77,53.89Zm13,93.71A15.89,15.89,0,0,1,198.21,160H152a32,32,0,0,0-32,32,16,16,0,0,1-21.31,15.07C62.49,194.3,40,164,40,128a88,88,0,0,1,87.09-88h.9a88.35,88.35,0,0,1,88,87.25A88.86,88.86,0,0,1,213.81,147.6ZM140,76a12,12,0,1,1-12-12A12,12,0,0,1,140,76ZM96,100A12,12,0,1,1,84,88,12,12,0,0,1,96,100Zm0,56a12,12,0,1,1-12-12A12,12,0,0,1,96,156Zm88-56a12,12,0,1,1-12-12A12,12,0,0,1,184,100Z',
    feedback: 'M168,112a8,8,0,0,1-8,8H96a8,8,0,0,1,0-16h64A8,8,0,0,1,168,112Zm-8,24H96a8,8,0,0,0,0,16h64a8,8,0,0,0,0-16Zm72-8A104,104,0,0,1,79.12,219.82L45.07,231.17a16,16,0,0,1-20.24-20.24l11.35-34.05A104,104,0,1,1,232,128Zm-16,0A88,88,0,1,0,51.81,172.06a8,8,0,0,1,.66,6.54L40,216,77.4,203.53a7.85,7.85,0,0,1,2.53-.42,8,8,0,0,1,4,1.08A88,88,0,0,0,216,128Z',
    injuries: 'M216,56H176V48a24,24,0,0,0-24-24H104A24,24,0,0,0,80,48v8H40A16,16,0,0,0,24,72V200a16,16,0,0,0,16,16H216a16,16,0,0,0,16-16V72A16,16,0,0,0,216,56ZM96,48a8,8,0,0,1,8-8h48a8,8,0,0,1,8,8v8H96ZM216,200H40V72H216V200Zm-56-64a8,8,0,0,1-8,8H136v16a8,8,0,0,1-16,0V144H104a8,8,0,0,1,0-16h16V112a8,8,0,0,1,16,0v16h16A8,8,0,0,1,160,136Z',
    draftList: 'M224,128a8,8,0,0,1-8,8H104a8,8,0,0,1,0-16H216A8,8,0,0,1,224,128ZM104,72H216a8,8,0,0,0,0-16H104a8,8,0,0,0,0,16ZM216,184H104a8,8,0,0,0,0,16H216a8,8,0,0,0,0-16ZM43.58,55.16,48,52.94V104a8,8,0,0,0,16,0V40a8,8,0,0,0-11.58-7.16l-16,8a8,8,0,0,0,7.16,14.32ZM79.77,156.72a23.73,23.73,0,0,0-9.6-15.95,24.86,24.86,0,0,0-34.11,4.7,23.63,23.63,0,0,0-3.57,6.46,8,8,0,1,0,15,5.47,7.84,7.84,0,0,1,1.18-2.13,8.76,8.76,0,0,1,12-1.59A7.91,7.91,0,0,1,63.93,159a7.64,7.64,0,0,1-1.57,5.78,1,1,0,0,0-.08.11L33.59,203.21A8,8,0,0,0,40,216H72a8,8,0,0,0,0-16H56l19.08-25.53A23.47,23.47,0,0,0,79.77,156.72Z',
    rosters: 'M244.8,150.4a8,8,0,0,1-11.2-1.6A51.6,51.6,0,0,0,192,128a8,8,0,0,1-7.37-4.89,8,8,0,0,1,0-6.22A8,8,0,0,1,192,112a24,24,0,1,0-23.24-30,8,8,0,1,1-15.5-4A40,40,0,1,1,219,117.51a67.94,67.94,0,0,1,27.43,21.68A8,8,0,0,1,244.8,150.4ZM190.92,212a8,8,0,1,1-13.84,8,57,57,0,0,0-98.16,0,8,8,0,1,1-13.84-8,72.06,72.06,0,0,1,33.74-29.92,48,48,0,1,1,58.36,0A72.06,72.06,0,0,1,190.92,212ZM128,176a32,32,0,1,0-32-32A32,32,0,0,0,128,176ZM72,120a8,8,0,0,0-8-8A24,24,0,1,1,87.24,82a8,8,0,1,0,15.5-4A40,40,0,1,0,37,117.51,67.94,67.94,0,0,0,9.6,139.19a8,8,0,1,0,12.8,9.61A51.6,51.6,0,0,1,64,128,8,8,0,0,0,72,120Z',
};

type Member = {
    names: string[];
    did: string;
    icon: keyof typeof MEMBER_ICONS;
};

/** Gymcord members come first on the page. Use their names as they write them, and only what they did. */
const MEMBERS: Member[] = [
    { names: ['Murmer'], did: 'Tested the site early and gave feedback', icon: 'feedback' },
    { names: ['Jard'], did: 'Tested the site early and gave feedback', icon: 'feedback' },
    {
        names: ['ApotheosisPink', 'razorbex', 'Grace', 'Summer'],
        did: 'Tested the site early and gave feedback',
        icon: 'feedback',
    },
    { names: ['Fantasy Hosts'], did: 'Host the leagues and tested the site early', icon: 'hosts' },
    { names: ['Ally'], did: 'Provided the school logos and Level 10 data', icon: 'logos' },
    { names: ['Harry Coo'], did: 'Tested the site early and gave feedback, motivation and design help', icon: 'design' },
    { names: ['Griffin'], did: 'Helped with the writing, early testing, data and easter eggs', icon: 'feedback' },
    {
        names: ['Gymfan95'],
        did: 'Made the NCAA injuries spreadsheet and helped update the 2027 rosters',
        icon: 'injuries',
    },
    {
        names: ['Bruin_Hokie'],
        did: 'Made the first Gymcord draft list, supported the fantasy sheets, helped update the 2027 rosters and put together the gymnast hometowns spreadsheet',
        icon: 'draftList',
    },
    { names: ['cosmiclovecat'], did: 'Made the fall training spreadsheet used to rank the Gymcord draft list', icon: 'draftList' },
    {
        names: ['enna', 'kale', 'sl'],
        did: 'Supported the fantasy sheets and helped update the 2027 rosters',
        icon: 'rosters',
    },
    { names: ['welcometomunity'], did: 'Started the 2027 roster spreadsheet', icon: 'rosters' },
];

/** An item with no public page has no href and isn't a link. */
const INSPIRATION: CreditGroup[] = [
    {
        title: 'Inspiration',
        items: [{ name: 'Gymlytics', role: 'Early inspiration for fantasy gymnastics' }],
    },
];

const DATA: CreditGroup[] = [
    {
        title: 'Gymnastics data',
        items: [
            {
                name: 'Road to Nationals',
                role: 'Meet schedule, meet scores and National Qualifying Scores (NQS)',
                href: 'https://roadtonationals.com',
            },
            {
                name: 'College Gym News',
                role: 'Transfers, injury updates, and a second check on the meet schedule',
                href: 'https://collegegymnews.com',
            },
            {
                name: 'Meet Scorebook',
                role: 'Club high scores for freshmen',
                href: 'https://meetscorebook.com',
            },
            {
                name: '2027 roster spreadsheet',
                role: 'Team rosters and class years, from Gymcord members',
            },
            {
                name: 'Gymcord draft list',
                role: 'The first ready-made draft list, also used for rosters. By Bruin_Hokie',
            },
            {
                name: 'Fall 2026 training spreadsheet',
                role: 'Who was seen training on each event, used to rank the Gymcord draft list. By cosmiclovecat',
            },
            {
                name: 'Spencer, Balance Beam Situation',
                role: '2027 depth charts, used to rank the Gymcord draft list',
                href: 'https://balancebeamsituation.com',
            },
            {
                name: 'Gymnast hometowns spreadsheet',
                role: 'Home states, majors and who has been elite. By Bruin_Hokie',
            },
            {
                name: 'NCAA WAG Injuries spreadsheet',
                role: 'Injury reports. By Gymfan95',
            },
            {
                name: 'College athletics sites',
                role: 'Corrected meet times. Team names and logos belong to their schools',
            },
        ],
    },
];

const OPEN_SOURCE: CreditGroup[] = [
    {
        title: 'Frontend',
        items: [
            { name: 'React & React DOM', role: 'UI library', license: 'MIT', href: 'https://react.dev' },
            { name: 'React Router', role: 'Client-side routing', license: 'MIT', href: 'https://reactrouter.com' },
            { name: 'Vite', role: 'Dev server & build tool', license: 'MIT', href: 'https://vitejs.dev' },
            { name: 'TypeScript', role: 'Static typing', license: 'Apache-2.0', href: 'https://www.typescriptlang.org' },
        ],
    },
    {
        title: 'Backend',
        items: [
            {
                name: 'Supabase',
                role: 'Postgres database, Discord auth, and auto-generated REST API',
                license: 'Apache-2.0',
                href: 'https://supabase.com',
            },
            {
                name: 'PostgreSQL',
                role: 'Relational database powering Supabase',
                license: 'PostgreSQL License',
                href: 'https://www.postgresql.org',
            },
        ],
    },
    {
        title: 'Typography & icons',
        items: [
            {
                name: 'M PLUS 1p',
                role: 'Main typeface',
                license: 'SIL Open Font License 1.1',
                href: 'https://fonts.google.com/specimen/M+PLUS+1p',
            },
            {
                name: 'Space Mono',
                role: 'Typeface for scores',
                license: 'SIL Open Font License 1.1',
                href: 'https://fonts.google.com/specimen/Space+Mono',
            },
            {
                name: 'Phosphor Icons',
                role: 'Icon set used throughout the Gymcord design system',
                license: 'MIT',
                href: 'https://phosphoricons.com',
            },
            {
                name: 'State Icons by Huseyn Aghayev',
                role: 'Shapes of the US states',
                license: 'MIT',
                href: 'https://github.com/ahuseyn/state-icons',
            },
            {
                name: 'Natural Earth',
                role: 'Shapes of countries',
                license: 'Public domain',
                href: 'https://www.naturalearthdata.com',
            },
        ],
    },
    // The sound only plays in live drafts.
    ...(LIVE_DRAFTS
        ? [
              {
                  title: 'Sound',
                  items: [
                      {
                          name: 'ElevenLabs (elevenlabs.io)',
                          role: 'Made the sound that plays when it\u2019s your turn in a live draft',
                          href: 'https://elevenlabs.io',
                      },
                  ],
              },
          ]
        : []),
    {
        title: 'Deployment',
        items: [
            {
                name: 'GitHub Actions',
                role: 'Builds and deploys this site on every push',
                license: 'MIT',
                href: 'https://github.com/actions',
            },
        ],
    },
];

function CreditItem({ item }: { item: Credit }) {
    const body = (
        <>
            <div className="credits-item__main">
                <span className="credits-item__name">{item.name}</span>
                <span className="credits-item__role">{item.role}</span>
            </div>
            {item.license && <span className="badge badge-muted">{item.license}</span>}
        </>
    );
    if (!item.href) return <div className="credits-item">{body}</div>;
    return (
        <a href={item.href} target="_blank" rel="noopener noreferrer" className="credits-item">
            {body}
        </a>
    );
}

function MemberCard({ member }: { member: Member }) {
    return (
        <li className="credits-member">
            <svg width="24" height="24" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">
                <path d={MEMBER_ICONS[member.icon]} />
            </svg>
            <div className="credits-member__main">
                <span className="credits-member__name">{member.names.join(', ')}</span>
                <span className="credits-member__did">{member.did}</span>
            </div>
        </li>
    );
}

function CreditGroups({ groups }: { groups: CreditGroup[] }) {
    return (
        <>
            {groups.map((group) => (
                <section key={group.title} className="credits-group">
                    <h2 className="section-title">{group.title}</h2>
                    <div className="credits-list">
                        {group.items.map((item) => <CreditItem key={item.name} item={item} />)}
                    </div>
                </section>
            ))}
        </>
    );
}

export function Credits() {
    return (
        <main className="page">
            <h1 className="page-title">Credits</h1>
            <p className="page-subtitle">
                Gymcord Fantasy is made by and for the Gymcord community.
            </p>

            <section className="credits-group">
                <h2 className="section-title">Gymcord members</h2>
                <ul className="credits-members">
                    {MEMBERS.map((member) => <MemberCard key={member.names[0]} member={member} />)}
                </ul>
                <p className="credits-thanks">Thank you to all members of Gymcord for making it so special.</p>
            </section>

            <CreditGroups groups={INSPIRATION} />
            <CreditGroups groups={DATA} />
            <p className="credits-note">The data sources listed here don’t run or sponsor this site.</p>
            <CreditGroups groups={OPEN_SOURCE} />

            <p className="credits-footnote">
                <Link to="/">Back home</Link>
            </p>
        </main>
    );
}
