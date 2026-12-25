import { SegmentedToggle } from 'gymcord-design-system';

type Choice = '30' | '60' | '90' | '120';

/** Seconds a live draft gives each pick, until the host changes it. The database starts there too. */
export const DEFAULT_PICK_SECONDS = 60;

/** How long each pick in a live draft can take. The same choices when creating a league and on the Draft tab. */
export function PickTimeToggle({ seconds, onChange }: { seconds: number; onChange: (seconds: number) => void }) {
    return (
        <SegmentedToggle
            size="sm"
            value={String(seconds) as Choice}
            onChange={(v: Choice) => onChange(Number(v))}
            options={[
                { value: '30', label: '30 sec' },
                { value: '60', label: '1 min' },
                { value: '90', label: '90 sec' },
                { value: '120', label: '2 min' }
            ]}
        />
    );
}
