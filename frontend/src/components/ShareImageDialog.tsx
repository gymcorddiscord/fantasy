import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, CopyIcon, Dialog, DownloadSimpleIcon, LoadingIndicator, ShareFatIcon } from 'gymcord-design-system';
import { canCopyImage, canShareImage, copyImage, shareImage } from '../lib/draftImage';
import { downloadFile } from '../lib/spreadsheet';

/**
 * Shows a picture before it goes anywhere. Phones share it or save it with their own share menu, straight from a tap,
 * which iPhones insist on. Computers copy it, to paste into a chat, or download it.
 */
export function ShareImageDialog({ title, alt, fileName, draw, onClose }: { title: string; /** What the picture shows, for screen readers. */ alt: string; fileName: string; draw: () => Promise<Blob>; onClose: () => void }) {
    const [image, setImage] = useState<Blob | 'failed' | null>(null);
    const [tries, setTries] = useState(0);
    const [done, setDone] = useState<string | null>(null);
    const blob = image instanceof Blob ? image : null;

    useEffect(() => {
        let gone = false;
        setImage(null);
        draw().then(
            (b) => !gone && setImage(b),
            () => !gone && setImage('failed')
        );
        return () => {
            gone = true;
        };
        // Draws what was on the page when Share was tapped.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tries]);

    const url = useMemo(() => (blob ? URL.createObjectURL(blob) : null), [blob]);
    useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

    async function copy() {
        setDone((await copyImage(blob!)) ? 'Copied. Paste it into a chat.' : 'Your browser didn’t allow copying. Download it instead.');
    }
    function download() {
        downloadFile(blob!, fileName);
        setDone('Saved to your downloads.');
    }

    const phone = blob !== null && canShareImage(blob, fileName);
    const copies = canCopyImage();
    // On the page itself: inside a panel that stays in view, it would open behind the header.
    return createPortal(
        <Dialog
            open
            onClose={onClose}
            title={title}
            actions={
                blob &&
                (phone ? (
                    <Button icon={<ShareFatIcon size={18} />} onClick={() => shareImage(blob, fileName)}>
                        Share or save
                    </Button>
                ) : (
                    <>
                        <Button variant={copies ? 'secondary' : 'primary'} icon={<DownloadSimpleIcon size={18} />} onClick={download}>
                            Download
                        </Button>
                        {copies && <Button icon={<CopyIcon size={18} />} onClick={copy}>Copy picture</Button>}
                    </>
                ))
            }
        >
            <div className="si">
                {url ? (
                    <img className="si__image" src={url} alt={alt} />
                ) : image === 'failed' ? (
                    <div className="si__wait">
                        <p>The picture didn’t load.</p>
                        <Button variant="secondary" onClick={() => setTries(tries + 1)}>
                            Try again
                        </Button>
                    </div>
                ) : (
                    <div className="si__wait">
                        <LoadingIndicator />
                    </div>
                )}
                <p className="si__done" role="status">
                    {done}
                </p>
            </div>
        </Dialog>,
        document.body
    );
}
