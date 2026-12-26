import type { ReactNode } from 'react';

/** Turns one thing on or off right away. In a form with a Save button, use a checkbox. */
export function Switch({ on, onChange, disabled, children }: { on: boolean; onChange: (on: boolean) => void; disabled?: boolean; children: ReactNode }) {
    return (
        <button type="button" role="switch" aria-checked={on} disabled={disabled} className="an-switch" onClick={() => onChange(!on)}>
            <span>{children}</span>
            <span className="an-switch__track" aria-hidden="true" />
        </button>
    );
}
