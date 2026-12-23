export interface StepIndicatorProps {
    /** What the steps add up to, e.g. "Create a league". */
    label: string;
    /** 1 for the first step. */
    step: number;
    count: number;
}

/** "Create a league, step 1 of 5" with a thin bar for each step. */
export function StepIndicator({ label, step, count }: StepIndicatorProps) {
    return (
        <div className="step-indicator">
            <span className="step-indicator__text">
                {label}, step {step} of {count}
            </span>
            <span className="step-indicator__bars" aria-hidden="true">
                {Array.from({ length: count }, (_, i) => (
                    <i key={i} className={i < step ? 'step-indicator__on' : undefined} />
                ))}
            </span>
        </div>
    );
}
