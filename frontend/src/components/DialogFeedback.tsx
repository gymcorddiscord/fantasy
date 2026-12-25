import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Button, TextField } from 'gymcord-design-system';
import { Dialog } from './Dialog';
import { api } from '../lib/api';

/**
 * Send feedback from inside a pop-up, where the button at the bottom of the page is out of reach.
 * Computers only: phones have no feedback button in pop-ups.
 * Put `button` first in the pop-up's actions, render `form` beside the pop-up, and give the pop-up
 * `under(onClose)`, so Escape closes only the form. `where` is saved with the page address.
 */
export function useDialogFeedback(where: string) {
    const { pathname } = useLocation();
    const [open, setOpen] = useState(false);
    const [message, setMessage] = useState('');
    const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');

    function close() {
        setOpen(false);
        // An unsent message is still there next time.
        if (status === 'sent') setMessage('');
        if (status !== 'sending') setStatus('idle');
    }

    async function send() {
        setStatus('sending');
        try {
            await api.submitFeedback(`${pathname} (${where})`, message.trim());
            setStatus('sent');
        } catch {
            setStatus('failed');
        }
    }

    return {
        under: (onClose: () => void) => () => {
            if (!open) onClose();
        },
        button: (
            <button type="button" className="dialog-feedback" onClick={() => setOpen(true)}>
                Send feedback
            </button>
        ),
        form: (
            <Dialog
                open={open}
                onClose={close}
                title={status === 'sent' ? 'Thanks!' : 'Send feedback'}
                actions={
                    status === 'sent' ? (
                        <Button onClick={close}>Close</Button>
                    ) : (
                        <>
                            <Button variant="tertiary" onClick={close}>
                                Cancel
                            </Button>
                            <Button disabled={status === 'sending' || !message.trim()} onClick={send}>
                                {status === 'sending' ? 'Sending' : 'Send'}
                            </Button>
                        </>
                    )
                }
            >
                {status === 'sent' ? (
                    <p>We got your message. Close this to go back to where you were.</p>
                ) : (
                    <>
                        <TextField label="What's wrong, or what would make this better?" value={message} onChange={setMessage} multiline rows={5} />
                        {status === 'failed' && <p className="tr-error">That didn't send. Check your connection and try again.</p>}
                    </>
                )}
            </Dialog>
        )
    };
}
