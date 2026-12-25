import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button, ChatIcon, TextField, Tooltip } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { api } from '../lib/api';
import { useAuth } from '../lib/AuthContext';

/**
 * Button in the footer, so it's at the bottom of every route. Auto-captures the current path rather than asking the
 * user to describe where they were. Logged out, it opens the feedback page, which
 * asks for a login.
 */
export function FeedbackButton() {
    const location = useLocation();
    const { user, outsider, loading } = useAuth();
    if (location.pathname === '/feedback') return null; // the page has its own form
    if (loading) return null;
    if (!user && !outsider) {
        return (
            <Link to="/feedback" className="gds-feedback-fab" aria-label="Send feedback">
                <ChatIcon size={20} aria-hidden="true" />
            </Link>
        );
    }
    return <FeedbackForm path={location.pathname} />;
}

/** The design system's feedback button, with the site's own pop-up so Back closes it. */
function FeedbackForm({ path }: { path: string }) {
    const [open, setOpen] = useState(false);
    const [message, setMessage] = useState('');
    const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

    function close() {
        setOpen(false);
        setMessage('');
        setStatus('idle');
    }

    async function send() {
        setStatus('sending');
        try {
            await api.submitFeedback(path, message.trim());
            setStatus('sent');
        } catch {
            setStatus('error');
        }
    }

    return (
        <>
            <Tooltip content="Report a bug or suggest an improvement" side="left">
                <button type="button" className="gds-feedback-fab" onClick={() => setOpen(true)} aria-label="Report feedback or a bug">
                    <ChatIcon size={20} />
                </button>
            </Tooltip>
            <Dialog
                open={open}
                onClose={close}
                title={status === 'sent' ? 'Thanks!' : 'Report feedback or a bug'}
                actions={
                    status === 'sent' ? (
                        <Button onClick={close}>Close</Button>
                    ) : (
                        <>
                            <Button variant="tertiary" onClick={close}>
                                Cancel
                            </Button>
                            <Button onClick={send} disabled={status === 'sending' || !message.trim()}>
                                {status === 'sending' ? 'Sending…' : 'Send'}
                            </Button>
                        </>
                    )
                }
            >
                {status === 'sent' ? (
                    <p className="gds-feedback-modal__note">
                        Your feedback was logged from <code>{path}</code>.
                    </p>
                ) : (
                    <>
                        <p className="gds-feedback-modal__note">
                            Logged from <code>{path}</code>
                        </p>
                        <TextField label="What happened?" value={message} onChange={setMessage} multiline rows={5} placeholder="What happened? What did you expect instead?" />
                        {status === 'error' && <p className="gds-feedback-modal__error">Something went wrong sending that. Try again.</p>}
                    </>
                )}
            </Dialog>
        </>
    );
}
