import { useState } from 'react';
import { TextField, Heading, Text, CheckIcon } from 'gymcord-design-system';
import { firstSwatches, markOn, TEAM_COLOR_SWATCHES } from '../lib/teamColors';
import { LeagueBadge } from './LeagueBadge';
import { LeagueIcon } from '../lib/api';
import { limitName, nameCount } from '../lib/names';

export interface TeamIdentityStepProps {
    teamName: string;
    onTeamNameChange: (name: string) => void;
    /** Selected swatch hex values, in pick order. 0, 1, or 2 entries. */
    colors: string[];
    onColorsChange: (colors: string[]) => void;
    leagueIcon: LeagueIcon;
    teamNameError?: string | null;
    /** Set when the player can't change the name: why. */
    nameLocked?: string;
    /** The name the team has while the field is empty. */
    nameUntilThen?: string;
    disabled?: boolean;
    /** Omits the "Set Up Your Team" heading — for reuse in a context (e.g. an
     *  already-titled Team Settings dialog) where that heading would duplicate
     *  the surrounding chrome. */
    hideHeading?: boolean;
    /** Where the form has to stay short: no league icon preview, and the name's count only shows near the limit. */
    compact?: boolean;
}

/**
 * Shared "name and personalize your team" step — used by the Join League
 * wizard (Step 3) and, per spec, meant to be reused by the Create League
 * flow's own Team Identity step. Purely presentational/controlled so it can
 * be dropped into either wizard's state machine unchanged.
 */
export function TeamIdentityStep({
    teamName,
    onTeamNameChange,
    colors,
    onColorsChange,
    leagueIcon,
    teamNameError,
    nameLocked,
    nameUntilThen,
    disabled,
    hideHeading,
    compact
}: TeamIdentityStepProps) {
    // Two rows to start with. Set once, so a color doesn't move or vanish as you pick.
    const [first] = useState(() => firstSwatches(colors));
    const [showAll, setShowAll] = useState(false);
    const open = showAll || colors.some((hex) => !first.some((s) => s.hex === hex));

    function toggleSwatch(hex: string) {
        if (disabled) return;
        if (colors.includes(hex)) {
            onColorsChange(colors.filter((c) => c !== hex));
        } else if (colors.length >= 2) {
            // Picking a 3rd swatch drops the oldest selection rather than
            // blocking the click — matches the design reference behavior.
            onColorsChange([colors[1], hex]);
        } else {
            onColorsChange([...colors, hex]);
        }
    }

    return (
        <div className="team-identity">
            {hideHeading ? null : <Heading level={2}>Set up your team</Heading>}

            <TextField
                label="Team name"
                value={teamName}
                onChange={(v) => onTeamNameChange(limitName(v, teamName))}
                placeholder="e.g. Vault Vixens"
                error={teamNameError ?? undefined}
                helperText={teamNameError ? undefined : nameLocked ?? nameCount(teamName, compact)}
                disabled={disabled || Boolean(nameLocked)}
            />

            {compact ? null : (
                <div className="team-identity__preview">
                    <span className="team-identity__preview-icon">
                        <LeagueBadge icon={leagueIcon} color1={colors[0] ?? null} color2={colors[1] ?? null} size="lg" />
                    </span>
                    <div className="team-identity__preview-text">
                        <strong>{teamName.trim() || nameUntilThen || 'Your team'}</strong>
                        <span>{colors.length === 2 ? 'How the league icon will look for you' : 'Pick two colors to see the league icon in them'}</span>
                    </div>
                </div>
            )}

            <div className="team-identity__color-picker">
                <div className="team-identity__colors-head">
                    <Text size="caption" tone="secondary">
                        Team colors (pick two)
                    </Text>
                    {colors.length === 2 ? (
                        <button type="button" className="team-identity__swap" disabled={disabled} onClick={() => onColorsChange([colors[1], colors[0]])}>
                            Swap colors
                        </button>
                    ) : null}
                </div>
                <div className="team-identity__swatch-grid" role="group" aria-label="Team colors">
                    {(open ? TEAM_COLOR_SWATCHES : first).map((swatch) => {
                        const selected = colors.includes(swatch.hex);
                        return (
                            <button
                                key={swatch.token}
                                type="button"
                                className={`team-identity__swatch${selected ? ' team-identity__swatch--selected' : ''}`}
                                style={{ backgroundColor: swatch.hex }}
                                title={swatch.label}
                                aria-pressed={selected}
                                aria-label={swatch.label}
                                disabled={disabled}
                                onClick={() => toggleSwatch(swatch.hex)}
                            >
                                {selected ? (
                                    <CheckIcon
                                        size={16}
                                        className="team-identity__swatch-check"
                                        style={{ color: markOn(swatch.hex) }}
                                    />
                                ) : null}
                            </button>
                        );
                    })}
                    {open ? null : (
                        <button
                            type="button"
                            className="team-identity__swatch team-identity__more"
                            aria-label={`More colors, ${TEAM_COLOR_SWATCHES.length} in all`}
                            disabled={disabled}
                            onClick={() => setShowAll(true)}
                        >
                            More
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
