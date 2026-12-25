/** Under every "Log in with Discord" button. People get stuck on Discord's own page, which we can't change or see. */
export function LoginHelp() {
    return (
        <details className="cl-more login-help">
            <summary>Trouble logging in?</summary>
            <dl>
                <dt>Discord says you’re not verified</dt>
                <dd>
                    In the Discord app, tap your picture, then the gear, then Account, then Verify. Tap the link in the email Discord sends you, then log in here again. If the email doesn’t show up, check your spam folder.
                    <p>You don’t need to change your email or set up an authenticator app.</p>
                </dd>
                <dt>You don’t see Verify</dt>
                <dd>Your email is probably verified, and this browser is logged in to a different Discord account. Go to discord.com in this same browser, log out, then log in with the account you use for Gymcord.</dd>
                <dt>It still won’t work</dt>
                <dd>If you’re on your phone, try a computer. If that doesn’t work either, ask for help in Gymcord.</dd>
            </dl>
        </details>
    );
}
