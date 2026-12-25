import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, SegmentedToggle, SignInWithDiscordButton } from 'gymcord-design-system';
import { api } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import { LoginHelp } from '../components/LoginHelp';

type Kind = 'Problem' | 'Idea' | 'Other';

const KINDS: { value: Kind; label: string }[] = [
    { value: 'Problem', label: 'Problem' },
    { value: 'Idea', label: 'Idea' },
    { value: 'Other', label: 'Other' }
];

const HINTS: Record<Kind, string> = {
    Problem: 'What happened, and what did you expect? If it’s about a score or a team, name the league, week and gymnast.',
    Idea: 'What would you like to do that you can’t do now?',
    Other: 'Tell us what’s on your mind.'
};

// The database takes up to 5,000 characters, including the "Problem: " in front.
const MAX_LENGTH = 4900;

/**
 * A page to link to from outside the site. Messages land in Admin > Feedback, the same place as the Send feedback button.
 * It opens logged out, but sending needs a login, which the database checks too.
 */
export function Feedback() {
    // Someone wrongly kept out as a non-member can still say so.
    const { user, outsider, signInWithDiscord } = useAuth();
    const [kind, setKind] = useState<Kind>('Problem');
    const [message, setMessage] = useState('');
    const [status, setStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
    const [error, setError] = useState('');
    const text = message.trim();

    async function send(e: FormEvent) {
        e.preventDefault();
        if (!text || status === 'sending') return;
        setStatus('sending');
        setError('');
        try {
            await api.submitFeedback('/feedback', `${kind}: ${text}`);
            setMessage('');
            setStatus('sent');
        } catch (err) {
            // 23514 is the hourly limit, which comes with its own wording.
            const { code, message: reason } = err as { code?: string; message?: string };
            setError(code === '23514' && reason ? reason : 'That didn’t send. Your message is still here, so try again in a minute.');
            setStatus('idle');
        }
    }

    if (!user && !outsider) {
        return (
            <main className="page page--prose">
                <h1 className="page-title">Send feedback</h1>
                <p className="page-subtitle">Found a problem or have an idea? Log in to tell the people who run Gymcord Fantasy.</p>
                <div className="fb">
                    <SignInWithDiscordButton label="Log in with Discord" onClick={signInWithDiscord} className="landing-discord" />
                    <LoginHelp />
                    <p className="fb__hint">After you log in, tap Send feedback at the bottom of any page.</p>
                </div>
                <FaqNote />
            </main>
        );
    }

    if (status === 'sent') {
        return (
            <main className="page page--prose">
                <div className="fb" role="status">
                    <h1 className="page-title">Thanks, feedback sent</h1>
                    <p className="page-subtitle">It goes to the people who run Gymcord Fantasy.</p>
                    <div className="fb__actions">
                        <Button variant="secondary" onClick={() => setStatus('idle')}>Send more feedback</Button>
                        <Link to="/">Back to Gymcord Fantasy</Link>
                    </div>
                </div>
            </main>
        );
    }

    return (
        <main className="page page--prose">
            <h1 className="page-title">Send feedback</h1>
            <p className="page-subtitle">
                Found a problem or have an idea? Tell the people who run Gymcord Fantasy.
            </p>
            <form className="fb" onSubmit={send}>
                <div className="fb__kind">
                    <SegmentedToggle options={KINDS} value={kind} onChange={setKind} />
                </div>
                <div>
                    <label className="fb__label" htmlFor="feedback-message">Your feedback</label>
                    <p className="fb__hint" id="feedback-hint">{HINTS[kind]}</p>
                    <textarea
                        id="feedback-message"
                        aria-describedby="feedback-hint"
                        rows={6}
                        maxLength={MAX_LENGTH}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                    />
                    <p className="fb__hint">Your account is sent with your message.</p>
                </div>
                {error && <p className="fb__error" role="alert">{error}</p>}
                <Button type="submit" variant="primary" disabled={!text || status === 'sending'}>
                    {status === 'sending' ? 'Sending…' : 'Send feedback'}
                </Button>
            </form>
            <FaqNote />
        </main>
    );
}

function FaqNote() {
    return (
        <p className="fb__else">
            Not sure how something works? Check the <Link to="/faq">FAQ</Link>. For your league’s rules or a roster mistake, ask your league host.
        </p>
    );
}
