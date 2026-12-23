import { ReactNode } from 'react';
import { previewPost } from '../lib/discordPreview';

const DAY_TIME: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' };

function fromNow(at: Date): string {
    const hours = Math.round((at.getTime() - Date.now()) / 3_600_000);
    return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(Math.abs(hours) < 36 ? hours : Math.round(hours / 24), Math.abs(hours) < 36 ? 'hour' : 'day');
}

/** The few bits of Discord formatting the bot uses: bold, times, and backslashes in front of symbols. */
function formatted(text: string): ReactNode[] {
    return text.split(/(\*\*[^*]+\*\*|<t:\d+:[FR]>)/).map((part, i) => {
        const time = part.match(/^<t:(\d+):([FR])>$/);
        if (time) {
            const at = new Date(Number(time[1]) * 1000);
            return <span key={i} className="dp__time">{time[2] === 'F' ? at.toLocaleString('en-US', DAY_TIME) : fromNow(at)}</span>;
        }
        const bold = part.match(/^\*\*([^*]+)\*\*$/);
        const plain = (bold ? bold[1] : part).replace(/\\(.)/g, '$1');
        return bold ? <strong key={i}>{plain}</strong> : plain;
    });
}

/** What the league's post looks like on Discord. `short` shows only the top and the Join button. */
export function DiscordPreview({ post, pitchHint, short = false }: { post: ReturnType<typeof previewPost>; pitchHint?: string; short?: boolean }) {
    const embed = post.embeds[0];
    const [pitch, ...facts] = embed.description.split('\n\n');
    return (
        <div className={`dp${short ? ' dp--short' : ''}`} role="group" aria-label="Preview of your Discord post">
            <img className="dp__avatar" src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" />
            <div className="dp__main">
                <p className="dp__name">Fantasy Bot <span className="dp__app">APP</span></p>
                <p>{formatted(post.content)}</p>
                <div className="dp__embed">
                    <p className="dp__title">{formatted(embed.title)}</p>
                    {pitch ? <p>{formatted(pitch)}</p> : pitchHint && <p className="dp__hint">{pitchHint}</p>}
                    {!short && (
                        <>
                            <p>{formatted(facts.join('\n\n'))}</p>
                            {embed.fields.map((f) => (
                                <div key={f.name}>
                                    <strong>{f.name}</strong>
                                    <p>{formatted(f.value)}</p>
                                </div>
                            ))}
                            {embed.footer && <p className="dp__footer">{embed.footer.text}</p>}
                        </>
                    )}
                </div>
                <span className="dp__button">Join league</span>
            </div>
        </div>
    );
}
