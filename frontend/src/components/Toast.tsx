import { createContext, ReactNode, useCallback, useContext, useRef, useState } from 'react';

type Tone = 'info' | 'success' | 'warning';
interface ToastItem {
    id: number;
    message: string;
    tone: Tone;
}

const ToastContext = createContext<(message: string, tone?: Tone) => void>(() => {});

/** Small transient notices ("Saved", "Bars is full") pinned to the bottom of the screen, above the feedback button. */
export function ToastProvider({ children }: { children: ReactNode }) {
    const [items, setItems] = useState<ToastItem[]>([]);
    const nextId = useRef(1);
    const show = useCallback((message: string, tone: Tone = 'info') => {
        const id = nextId.current++;
        setItems((prev) => [...prev.filter((t) => t.message !== message), { id, message, tone }].slice(-3));
        window.setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 3200);
    }, []);
    return (
        <ToastContext.Provider value={show}>
            {children}
            <div className="toast-stack" aria-live="polite">
                {items.map((t) => (
                    <div key={t.id} className={`toast toast--${t.tone}`}>
                        {t.message}
                    </div>
                ))}
            </div>
        </ToastContext.Provider>
    );
}

export function useToast() {
    return useContext(ToastContext);
}
