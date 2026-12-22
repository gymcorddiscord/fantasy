import { useState, useSyncExternalStore } from 'react';
import { Button } from 'gymcord-design-system';
import { canPromptInstall, isInstalled, onInstallPromptChange, promptInstall } from '../lib/homeScreen';

const IS_ANDROID = /Android/i.test(navigator.userAgent);

function IPhoneSteps() {
    return (
        <section className="add-phone__steps">
            <h2>iPhone</h2>
            <ol>
                <li>Open this page in Safari.</li>
                <li>Tap the Share button. If you don’t see it, tap ••• first.</li>
                <li>Tap <strong>Add to Home Screen</strong>. You may need to scroll down or tap More.</li>
                <li>If you see <strong>Open as Web App</strong>, leave it on. Tap <strong>Add</strong>.</li>
                <li>Open Gymcord from your home screen and log in with Discord.</li>
            </ol>
        </section>
    );
}

function AndroidSteps() {
    const canPrompt = useSyncExternalStore(onInstallPromptChange, canPromptInstall);
    const [added, setAdded] = useState(false);
    return (
        <section className="add-phone__steps">
            <h2>Android</h2>
            {added ? (
                <p>Added. Open Gymcord from your home screen.</p>
            ) : canPrompt ? (
                <Button onClick={async () => setAdded(await promptInstall())}>Add to home screen</Button>
            ) : (
                <ol>
                    <li>Open this page in Chrome.</li>
                    <li>Tap the ⋮ menu, then <strong>Add to home screen</strong>.</li>
                    <li>Tap <strong>Install</strong>, then open Gymcord from your home screen.</li>
                </ol>
            )}
        </section>
    );
}

export function AddToPhone() {
    return (
        <main className="page page--prose">
            <h1 className="page-title">Add to your phone</h1>
            {isInstalled() ? (
                <p className="page-subtitle">You’re using Gymcord from your home screen.</p>
            ) : (
                <>
                    <p className="page-subtitle">Put Gymcord Fantasy on your home screen. It opens full screen, like an app.</p>
                    <div className="add-phone">
                        {IS_ANDROID ? <><AndroidSteps /><IPhoneSteps /></> : <><IPhoneSteps /><AndroidSteps /></>}
                    </div>
                </>
            )}
        </main>
    );
}
