import { faqGroups } from '../lib/faq';
import { useSeason } from '../lib/SeasonContext';

export function Faq() {
    const season = useSeason();
    return (
        <main className="page page--prose">
            <h1 className="page-title">FAQ</h1>
            <p className="page-subtitle">How Gymcord Fantasy works. Tap a question to see the answer.</p>
            <div className="faq">
                {faqGroups(season).map((group) => (
                    <section key={group.title}>
                        <h2 className="faq__group">{group.title}</h2>
                        {group.items.map(({ q, a }) => (
                            <details key={q} className="cl-more faq__item">
                                <summary>{q}</summary>
                                <div className="faq__answer">{a}</div>
                            </details>
                        ))}
                    </section>
                ))}
            </div>
        </main>
    );
}
