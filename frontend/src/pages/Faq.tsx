import { SearchBar } from 'gymcord-design-system';
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useKept } from '../lib/kept';
import { faqGroups, Question } from '../lib/faq';
import { searchFaq } from '../lib/faqSearch';
import { useSeason } from '../lib/SeasonContext';

export function Faq() {
    const season = useSeason();
    const [query, setQuery] = useKept('search', '');
    const groups = faqGroups(season);
    /** A link can open one question: #/faq?open=waivers */
    const asked = useSearchParams()[0].get('open');
    const searching = query.trim() !== '';
    const found = searching ? searchFaq(groups, query) : [];

    return (
        <main className="page page--prose">
            <h1 className="page-title">FAQ</h1>
            <div className="faq">
                {/* Enter puts a phone's keyboard away, as on Gymnast stats. */}
                <div role="search" onKeyDown={(e) => e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.blur()}>
                    <SearchBar value={query} onChange={setQuery} placeholder="Search the FAQ" />
                    <p className="sr-only" role="status">
                        {searching && `${found.length || 'No'} ${found.length === 1 ? 'question' : 'questions'} found`}
                    </p>
                </div>
                {!searching &&
                    groups.map((group) => (
                        <section key={group.title}>
                            <h2 className="faq__group">{group.title}</h2>
                            {group.items.map((item) => (
                                <Item key={item.q} item={item} asked={item.id !== undefined && item.id === asked} />
                            ))}
                        </section>
                    ))}
                {found.length > 0 && (
                    <section aria-label="Search results">
                        {found.map((item) => (
                            <Item key={item.q} item={item} open={found.length === 1} />
                        ))}
                    </section>
                )}
                {searching && found.length === 0 && (
                    <p className="faq__none">
                        Nothing here matches that. Try a different word, or <Link to="/feedback">ask us</Link>.
                    </p>
                )}
            </div>
        </main>
    );
}

function Item({ item, open = false, asked = false }: { item: Question; open?: boolean; /** Someone followed a link to it. */ asked?: boolean }) {
    const ref = useRef<HTMLDetailsElement>(null);
    useEffect(() => {
        if (asked) ref.current?.scrollIntoView({ block: 'center' });
    }, []);
    return (
        <details ref={ref} className="cl-more faq__item" open={open || asked}>
            <summary>{item.q}</summary>
            <div className="faq__answer">{item.a}</div>
        </details>
    );
}
