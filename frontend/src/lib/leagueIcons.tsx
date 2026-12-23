import {
    BooksIcon,
    ButterflyIcon,
    CoinsIcon,
    ConfettiIcon,
    CrownIcon,
    DiceThreeIcon,
    EvergreenTreeIcon,
    ExamIcon,
    FastForwardIcon,
    FireIcon,
    GiftIcon,
    GlobeIcon,
    GraduationCapIcon,
    HandPeaceIcon,
    MagicWandIcon,
    MedalIcon,
    MoonStarsIcon,
    MusicNotesIcon,
    PaletteIcon,
    PawPrintIcon,
    ShootingStarIcon,
    SnowflakeIcon,
    SparkleIcon,
    StarIcon,
    StudentIcon,
    TrophyIcon,
    YinYangIcon,
    type IconProps
} from 'gymcord-design-system';
import { LeagueIcon } from './api';
import { LEAGUE_ICON_ART } from './leagueIconArt';

function drawn(name: keyof typeof LEAGUE_ICON_ART) {
    return function DrawnIcon({ size = 18, ...props }: IconProps) {
        return (
            <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" {...props}>
                {LEAGUE_ICON_ART[name]}
            </svg>
        );
    };
}

/** Every league icon option, keyed by the value stored on `leagues.league_icon` — shared between the pickers and any badge that renders a league's chosen icon. */
export const LEAGUE_ICON_COMPONENTS: Record<LeagueIcon, (props: IconProps) => JSX.Element> = {
    books: BooksIcon,
    butterfly: ButterflyIcon,
    coins: CoinsIcon,
    confetti: ConfettiIcon,
    crown: CrownIcon,
    'dice-three': DiceThreeIcon,
    'evergreen-tree': EvergreenTreeIcon,
    exam: ExamIcon,
    'fast-forward': FastForwardIcon,
    fire: FireIcon,
    gift: GiftIcon,
    globe: GlobeIcon,
    'graduation-cap': GraduationCapIcon,
    'hand-peace': HandPeaceIcon,
    'magic-wand': MagicWandIcon,
    medal: MedalIcon,
    'moon-stars': MoonStarsIcon,
    'music-notes': MusicNotesIcon,
    palette: PaletteIcon,
    'paw-print': PawPrintIcon,
    'shooting-star': ShootingStarIcon,
    snowflake: SnowflakeIcon,
    sparkle: SparkleIcon,
    star: StarIcon,
    student: StudentIcon,
    trophy: TrophyIcon,
    unicorn: drawn('unicorn'),
    'yin-yang': YinYangIcon,
    vault: drawn('vault'),
    bars: drawn('bars'),
    beam: drawn('beam'),
    floor: drawn('floor'),
    leotard: drawn('leotard'),
    'perfect-10': drawn('perfect-10'),
    'hair-bow': drawn('hair-bow'),
    sec: drawn('sec'),
    'big-ten': drawn('big-ten'),
    'big-12': drawn('big-12'),
    acc: drawn('acc'),
    lightning: drawn('lightning'),
    heart: drawn('heart'),
    rainbow: drawn('rainbow'),
    gem: drawn('gem')
};

/** What a host can pick from (coins, dice and yin yang aren't offered any more, but still draw), in the order the pickers show it. */
export const LEAGUE_ICON_GROUPS: { name: string; icons: { value: LeagueIcon; label: string }[] }[] = [
    {
        name: 'Gymnastics',
        icons: [
            { value: 'vault', label: 'Vault' },
            { value: 'bars', label: 'Bars' },
            { value: 'beam', label: 'Beam' },
            { value: 'floor', label: 'Floor' },
            { value: 'leotard', label: 'Leotard' },
            { value: 'perfect-10', label: 'Perfect 10' },
            { value: 'hair-bow', label: 'Hair bow' }
        ]
    },
    {
        name: 'Conferences',
        icons: [
            { value: 'sec', label: 'SEC' },
            { value: 'big-ten', label: 'Big Ten' },
            { value: 'big-12', label: 'Big 12' },
            { value: 'acc', label: 'ACC' }
        ]
    },
    {
        name: 'Winning',
        icons: [
            { value: 'trophy', label: 'Trophy' },
            { value: 'medal', label: 'Medal' },
            { value: 'crown', label: 'Crown' },
            { value: 'star', label: 'Star' },
            { value: 'sparkle', label: 'Sparkle' },
            { value: 'shooting-star', label: 'Shooting star' },
            { value: 'fire', label: 'Fire' },
            { value: 'lightning', label: 'Lightning' }
        ]
    },
    {
        name: 'Animals and magic',
        icons: [
            { value: 'unicorn', label: 'Unicorn' },
            { value: 'butterfly', label: 'Butterfly' },
            { value: 'paw-print', label: 'Paw print' },
            { value: 'magic-wand', label: 'Magic wand' },
            { value: 'heart', label: 'Heart' },
            { value: 'rainbow', label: 'Rainbow' }
        ]
    },
    {
        name: 'Sky and seasons',
        icons: [
            { value: 'moon-stars', label: 'Moon and stars' },
            { value: 'snowflake', label: 'Snowflake' },
            { value: 'evergreen-tree', label: 'Evergreen tree' },
            { value: 'globe', label: 'Globe' }
        ]
    },
    {
        name: 'Fun',
        icons: [
            { value: 'confetti', label: 'Confetti' },
            { value: 'gift', label: 'Gift' },
            { value: 'gem', label: 'Gem' },
            { value: 'palette', label: 'Palette' },
            { value: 'music-notes', label: 'Music notes' },
            { value: 'hand-peace', label: 'Peace sign' },
            { value: 'fast-forward', label: 'Fast forward' }
        ]
    },
    {
        name: 'School',
        icons: [
            { value: 'books', label: 'Books' },
            { value: 'exam', label: 'Exam' },
            { value: 'student', label: 'Student' },
            { value: 'graduation-cap', label: 'Graduation cap' }
        ]
    }
];

export const LEAGUE_ICON_COUNT = LEAGUE_ICON_GROUPS.reduce((n, g) => n + g.icons.length, 0);

/** For an icon this version doesn't know, such as one added after someone opened the page. */
export function leagueIconComponent(icon: LeagueIcon) {
    return LEAGUE_ICON_COMPONENTS[icon] ?? StarIcon;
}
