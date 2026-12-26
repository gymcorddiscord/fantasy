import { Text } from 'gymcord-design-system';

/** One choice from a short list, each on its own line. */
export function ChoiceList<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
    return (
        <div className="priority-list" role="radiogroup" aria-label={label}>
            {options.map((o) => (
                <button key={o.value} type="button" className="priority-opt" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}>
                    <span className={`priority-check cl-radio${value === o.value ? ' priority-check--on' : ''}`} />
                    <Text size="caption">{o.label}</Text>
                </button>
            ))}
        </div>
    );
}
