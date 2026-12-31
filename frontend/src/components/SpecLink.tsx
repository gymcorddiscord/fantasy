import { useEffect, useRef, useState } from 'react';
import { Button, LinkSimpleIcon, LoadingIndicator } from 'gymcord-design-system';
import { copyText, specLink } from '../lib/clipboard';
import { supabase } from '../lib/supabase';
import { tradeErrorMessage } from '../lib/trades';
import { Dialog } from './Dialog';
import { DraftIcon } from './DraftIcons';
import { useToast } from './Toast';
import '../styles/live-draft.css';

/** What players are told. */
export const WATCHED_NOTE = 'Gymcord members with the league host’s spec link can watch this draft.';

/**
 * The league host's pop-up for spec mode: makes the link other members can watch the live draft with, shares it, and turns it off.
 * Only the host can read the link (draft_watch_link in the database).
 */
export function SpecLinkDialog({ leagueId, name, onClose }: { leagueId: number; name: string; onClose: () => void }) {
    const toast = useToast();
    /** Undefined while it loads. Null when watching is off. */
    const [code, setCode] = useState<string | null>();
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    /** Asked to turn it off, and being asked if they're sure. */
    const [sure, setSure] = useState(false);
    // Phones and tablets have a share menu with their chats in it.
    const menu = window.matchMedia('(pointer: coarse)').matches && Boolean(navigator.share);
    const box = useRef<HTMLInputElement>(null);
    async function load() {
        setFailed(false);
        const { data, error } = await supabase.rpc('draft_watch_link', { p_league: leagueId });
        if (error) setFailed(true);
        else setCode(data as string | null);
    }
    useEffect(() => {
        load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [leagueId]);

    async function set(on: boolean) {
        setBusy(true);
        const { data, error } = await supabase.rpc('set_draft_watch_link', { p_league: leagueId, p_on: on });
        setBusy(false);
        setSure(false);
        if (error) {
            toast(tradeErrorMessage(error), 'warning');
            return;
        }
        setCode(data as string | null);
        if (!on) toast('Spec link turned off', 'success');
    }
    async function share() {
        const url = specLink(code!);
        if (menu) {
            try {
                await navigator.share({ title: `Watch the ${name} draft`, url });
                return;
            } catch (e) {
                // They closed the share menu.
                if (e instanceof DOMException && e.name === 'AbortError') return;
            }
        }
        if (await copyText(url)) toast('Spec link copied', 'success');
        else {
            box.current?.select();
            toast('Couldn’t copy the link. Select it and copy it yourself.', 'warning');
        }
    }

    return (
        <Dialog
            open
            title="Spec link"
            onClose={onClose}
            actions={
                failed ? (
                    <Button onClick={load}>Try again</Button>
                ) : code && sure ? (
                    <>
                        <Button variant="tertiary" disabled={busy} onClick={() => set(false)}>
                            Turn off
                        </Button>
                        <Button onClick={() => setSure(false)}>Keep the link</Button>
                    </>
                ) : code ? (
                    <>
                        <Button variant="tertiary" onClick={() => setSure(true)}>
                            Turn off link
                        </Button>
                        <Button icon={<LinkSimpleIcon size={18} />} onClick={share}>
                            {menu ? 'Share' : 'Copy'} spec link
                        </Button>
                    </>
                ) : code === null ? (
                    <Button disabled={busy} onClick={() => set(true)}>
                        Create spec link
                    </Button>
                ) : undefined
            }
        >
            {failed ? (
                <p>Couldn’t load your spec link. Check your connection and try again.</p>
            ) : code === undefined ? (
                <LoadingIndicator />
            ) : code && sure ? (
                <div className="wd-link">
                    <p>Turn off this link? It stops working for good, and anyone watching with it can’t see the draft anymore. You can create a new link anytime.</p>
                </div>
            ) : (
                <div className="wd-link">
                    <p>Gymcord members with the spec link can watch your draft, even if they aren’t in the league. They can’t pick, and they never see draft lists.</p>
                    {code && <input ref={box} readOnly aria-label="Spec link" value={specLink(code)} onFocus={(e) => e.target.select()} />}
                </div>
            )}
        </Dialog>
    );
}

/**
 * On the waiting page. The league host opens the spec link here, and players are told when there is one.
 * `watched` is undefined on a database that doesn't have spec links yet.
 */
export function SpecLine({ leagueId, name, isHost, watched }: { leagueId: number; name: string; isHost: boolean; watched: boolean | undefined }) {
    const [open, setOpen] = useState(false);
    if (watched === undefined || (!isHost && !watched)) return null;
    return (
        <div className="tr-meta wd-line">
            <DraftIcon name="eye" size={18} />
            {isHost ? (
                <div>
                    <button type="button" className="dl-link" onClick={() => setOpen(true)}>
                        {watched ? 'Share or turn off your spec link' : 'Create a spec link'}
                    </button>
                    <span>{watched ? 'Gymcord members with the link can watch.' : 'Let other Gymcord members watch.'}</span>
                </div>
            ) : (
                <span>{WATCHED_NOTE}</span>
            )}
            {open && <SpecLinkDialog leagueId={leagueId} name={name} onClose={() => setOpen(false)} />}
        </div>
    );
}
