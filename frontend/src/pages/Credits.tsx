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

/** People and data come first. An item with no public page has no href and isn't a link. */
const PEOPLE_AND_DATA: CreditGroup[] = [
    {
        title: 'Early testers',
        items: [
            { name: 'Murmer', role: 'Early testing and feedback' },
            { name: 'Jard', role: 'Early testing and feedback' },
        ],
    },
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
                role: 'Injury updates, and a second check on the meet schedule',
                href: 'https://collegegymnews.com',
            },
            {
                name: 'Meet Scorebook',
                role: 'Club high scores for freshmen',
                href: 'https://meetscorebook.com',
            },
            {
                name: '2027 roster spreadsheet',
                role: 'Team rosters and class years. Started by welcometomunity on Discord and updated by kale2497, kallaxmalmbilly, Gymfan95, enna2102, Bruin_Hokie and sl559',
            },
            {
                name: 'Gymcord draft list',
                role: 'The ready-made draft list, also used for rosters. Made by Bruin_Hokie',
            },
            {
                name: 'NCAA WAG Injuries spreadsheet',
                role: 'Injury reports. Made by Gymfan95',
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
        ],
    },
    // The sound only plays in live drafts, which aren't on the live site yet.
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
                Thanks to the people, data sources and open source projects behind Gymcord Fantasy.
                The sources listed here don’t run or sponsor this site.
            </p>

            <CreditGroups groups={PEOPLE_AND_DATA} />
            <CreditGroups groups={OPEN_SOURCE} />

            <p className="credits-footnote">
                <Link to="/">Back home</Link>
            </p>
        </main>
    );
}
