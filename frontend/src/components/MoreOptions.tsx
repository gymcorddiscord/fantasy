import { useState, type ReactNode } from 'react';

/** Settings most hosts leave alone, folded into one line that shows the current choice. */
export function MoreOptions({ title, hint, current, alert, startOpen = false, onToggle, children }: { title: string; /** What's inside, for a line whose name doesn't say it all. */ hint?: string; current?: string; /** The choice has a problem that stops the host from going on. */ alert?: boolean; /** Read once, when it appears. */ startOpen?: boolean; onToggle?: (open: boolean) => void; children: ReactNode }) {
    const [openAtFirst] = useState(startOpen);
    return (
        <details className="cl-more" open={openAtFirst} onToggle={(e) => e.target === e.currentTarget && onToggle?.(e.currentTarget.open)}>
            <summary>
                {hint ? (
                    <span className="cl-more__title">
                        {title}
                        <small>{hint}</small>
                    </span>
                ) : (
                    title
                )}
                {current && <span className={alert ? 'cl-more__alert' : undefined}>{current}</span>}
            </summary>
            <div className="cl-more__body">{children}</div>
        </details>
    );
}
