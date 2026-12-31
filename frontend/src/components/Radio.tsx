import type { Ref } from 'react';

/** One choice of a few, with a smaller line under it if it needs one. */
export function Radio({ box, name, label, note, on, disabled, onChange }: { box?: Ref<HTMLInputElement>; name: string; label: string; note?: string; on: boolean; disabled?: boolean; onChange: () => void }) {
    return (
        <label className="ls-check">
            <input ref={box} type="radio" name={name} checked={on} disabled={disabled} onChange={onChange} />
            <span>
                {label}
                {note && <small>{note}</small>}
            </span>
        </label>
    );
}
