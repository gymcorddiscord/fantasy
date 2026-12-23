import { createContext, ReactNode, useCallback, useContext, useRef, useState } from 'react';

type Tone = 'info' | 'success' | 'warning';
interface ToastLink {
    href: string;
    label: string;
}
interface ToastAction {
    label: string;
    onClick: () => void;
}
interface ToastItem {
    id: number;
    message: string;
    tone: Tone;
    link?: ToastLink | ToastAction;
}

const ToastContext = createContext<(message: string, tone?: Tone, link?: ToastLink | ToastAction) => void>(() => {});

/** Small transient notices ("Saved", "Bars is full") pinned to the bottom of the screen. */
export function ToastProvider({ children }: { children: ReactNode }) {
    const [items, setItems] = useState<ToastItem[]>([]);
    const nextId = useRef(1);
    const show = useCallback((message: string, tone: Tone = 'info', link?: ToastLink | ToastAction) => {
        const id = nextId.current++;
        setItems((prev) => [...prev.filter((t) => t.message !== message), { id, message, tone, link }].slice(-3));
        window.setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), link ? 10000 : 3200); // longer when there's something to tap
    }, []);
    return (
        <ToastContext.Provider value={show}>
            {children}
            <div className="toast-stack" aria-live="polite">
                {items.map((t) => (
                    <div key={t.id} className={`toast toast--${t.tone}`}>
                        {t.message}
                        {t.link && 'onClick' in t.link && (
                            <button
                                type="button"
                                onClick={() => {
                                    setItems((prev) => prev.filter((i) => i.id !== t.id));
                                    (t.link as ToastAction).onClick();
                                }}
                            >
                                {t.link.label}
                            </button>
                        )}
                        {t.link && 'href' in t.link && (
                            <a href={t.link.href} target="_blank" rel="noreferrer">
                                {t.link.label}
                            </a>
                        )}
                    </div>
                ))}
            </div>
        </ToastContext.Provider>
    );
}

export function useToast() {
    return useContext(ToastContext);
}
