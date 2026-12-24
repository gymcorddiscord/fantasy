/** Off unless the host turns it on. Only for drafts on the site. */
export function HardModeField({ value, onChange }: { value: boolean; onChange: (on: boolean) => void }) {
    return (
        <label className="ls-check hard-mode">
            <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
            <span>
                Hard mode
                <small>Gymnasts’ stats are hidden from everyone until the draft ends.</small>
            </span>
        </label>
    );
}
