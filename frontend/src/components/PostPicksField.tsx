/** Off unless the host turns it on. Only for live drafts with a private Discord channel. */
export function PostPicksField({ value, onChange }: { value: boolean; onChange: (on: boolean) => void }) {
    return (
        <label className="ls-check post-picks">
            <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
            <span>
                Bot posts picks in Discord channel
                <span className="ls-fine">After every round, without pinging anyone.</span>
            </span>
        </label>
    );
}
