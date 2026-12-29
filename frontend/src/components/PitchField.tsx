import { useId } from 'react';
import type { PoolLimit } from '../lib/draftPool';
import { pitchIdea } from '../lib/leagueIdeas';

/** Why someone should join, for the Discord post. The example shows before anyone taps the field, which TextField doesn't do. */
export function PitchField({ value, onChange, left, limit, disabled }: { value: string; onChange: (v: string) => void; /** Characters left. Below zero, it's too long. */ left: number; limit: PoolLimit; disabled?: boolean }) {
    const id = useId();
    return (
        <div className="cl-pitch">
            <label htmlFor={id}>Your pitch (optional)</label>
            <textarea id={id} rows={2} value={value} placeholder={pitchIdea(limit)} disabled={disabled} aria-invalid={left < 0} aria-describedby={left < 0 ? `${id}-error` : undefined} onChange={(e) => onChange(e.target.value)} />
            {left < 0 && (
                <p id={`${id}-error`} role="alert">
                    {-left} {left === -1 ? 'character' : 'characters'} too long
                </p>
            )}
        </div>
    );
}
