import { LeagueIcon } from '../lib/api';
import { LEAGUE_ICON_COUNT, LEAGUE_ICON_GROUPS, leagueIconComponent } from '../lib/leagueIcons';
import { iconOn } from '../lib/teamColors';

/** Shown right away when creating a league. An icon picked from the full list takes the first spot. */
const QUICK: LeagueIcon[] = ['star', 'beam', 'hair-bow', 'perfect-10', 'unicorn', 'trophy', 'leotard', 'crown', 'fire', 'butterfly', 'heart'];

const LABELS = Object.fromEntries(LEAGUE_ICON_GROUPS.flatMap((g) => g.icons).map((i) => [i.value, i.label])) as Record<LeagueIcon, string>;

interface PickerProps {
    value: LeagueIcon;
    onChange: (icon: LeagueIcon) => void;
    /** The host's team colors. With both, the picked icon shows in them. */
    colors?: string[];
    disabled?: boolean;
}

function IconChoice({ icon, value, onChange, colors = [], disabled }: PickerProps & { icon: LeagueIcon }) {
    const Icon = leagueIconComponent(icon);
    const on = icon === value;
    return (
        <button
            type="button"
            className={`league-icon${on ? ' league-icon--on' : ''}`}
            style={on && colors.length === 2 ? { color: iconOn(colors[0], colors[1]), background: colors[1] } : undefined}
            aria-pressed={on}
            aria-label={LABELS[icon]}
            title={LABELS[icon]}
            disabled={disabled}
            onClick={() => onChange(icon)}
        >
            <Icon size={26} />
        </button>
    );
}

export function LeagueIconRow({ onShowAll, ...picker }: PickerProps & { onShowAll: () => void }) {
    const shown = QUICK.includes(picker.value) ? QUICK : [picker.value, ...QUICK.slice(0, -1)];
    return (
        <div className="league-icons" role="group" aria-label="League icon">
            <span className="league-icons__label">League icon</span>
            <div className="league-icons__row">
                {shown.map((icon) => (
                    <IconChoice key={icon} icon={icon} {...picker} />
                ))}
                <button type="button" className="league-icon league-icon--all" aria-label={`See all ${LEAGUE_ICON_COUNT} icons`} disabled={picker.disabled} onClick={onShowAll}>
                    All {LEAGUE_ICON_COUNT}
                </button>
            </div>
        </div>
    );
}

export function LeagueIconList(picker: PickerProps) {
    return (
        <div className="league-icons league-icons--all">
            {LEAGUE_ICON_GROUPS.map((g) => (
                <div key={g.name} className="league-icons__group" role="group" aria-label={g.name}>
                    <span className="league-icons__label">{g.name}</span>
                    <div className="league-icons__grid">
                        {g.icons.map((i) => (
                            <IconChoice key={i.value} icon={i.value} {...picker} />
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}
