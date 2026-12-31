import type { ReactNode } from 'react';

/** Turns one thing on or off right away. In a form with a Save button, use a checkbox. */
export function Switch({ on, onChange, disabled, describedBy, children }: { on: boolean; onChange: (on: boolean) => void; disabled?: boolean; /** The id of a line that explains it. */ describedBy?: string; children: ReactNode }) {
    return (
        <button type="button" role="switch" aria-checked={on} aria-describedby={describedBy} disabled={disabled} className="an-switch" onClick={() => onChange(!on)}>
            <span>{children}</span>
            <span className="an-switch__track" aria-hidden="true" />
        </button>
    );
}
