import { isValidElement, ReactNode } from 'react';
import type { Question, QuestionGroup } from './faq';
import { normalize } from './search';

/** Words that say nothing about the topic, so "how do I trade" looks for "trade". */
const FILLER = new Set(
    'a about after an and are be before can cant do does dont for get happen happens have how i if im in is it many me much my not of on or our out should someone the there to we what whats when where which who why will with you your'.split(' ')
);

/** Ends of words that don't change the topic: trade, trades, trading and traded are the same. */
const stem = (w: string) => {
    const short = w.replace(/(ies|ied|ing|ed|es|s|y|e)$/, '');
    return short.length < 3 ? w : short.replace(/([^aeiou])\1$/, '$1');
};

/** What people may type, and the word the FAQ uses for it. Both find the answer. */
const SAME_AS = new Map(
    Object.entries({
        admin: 'host',
        colour: 'color',
        commish: 'host',
        commissioner: 'host',
        cost: 'free',
        injury: 'hurt',
        money: 'free',
        owner: 'host',
        paid: 'free',
        pay: 'free',
        points: 'score',
        price: 'free',
        quit: 'leave',
        snake: 'order',
        swap: 'trade'
    }).map(([typed, ours]) => [stem(typed), ours])
);

const same = (word: string, typed: string) => word.startsWith(typed) || stem(word) === stem(typed);

/**
 * The questions that have every word, best first: a word in the question (or its `also`) beats one
 * in the answer. When none has them all, the ones with the most, if that's at least half.
 */
export function searchFaq(groups: QuestionGroup[], query: string): Question[] {
    // The site says draft pool, and most fantasy sites say free agents.
    const typed = words(query.replace(/free agents?/gi, 'draft pool'));
    const topic = typed.filter((w) => !FILLER.has(w));
    const wanted = topic.length ? topic : typed;
    const count = (text: string[]) =>
        wanted.filter((w) => {
            const ours = SAME_AS.get(stem(w));
            return text.some((t) => same(t, w) || (ours && same(t, ours)));
        }).length;

    const scored = groups
        .flatMap((g) => g.items)
        .map((item) => {
            const question = words(`${item.q} ${item.also ?? ''}`);
            return { item, inQuestion: count(question), found: count([...question, ...words(textOf(item.a))]) };
        });
    const most = Math.max(...scored.map((x) => x.found));
    if (most === 0 || most < wanted.length / 2) return [];
    return scored
        .filter((x) => x.found === most)
        .sort((a, b) => b.inQuestion - a.inQuestion)
        .map((x) => x.item);
}

const words = (s: string) => normalize(s).split(' ').filter(Boolean);

/** The words in an answer, without its formatting. */
function textOf(node: ReactNode): string {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textOf).join('');
    // The space keeps the last word of one paragraph apart from the first of the next.
    if (isValidElement<{ children?: ReactNode }>(node)) return node.type === 'strong' ? textOf(node.props.children) : `${textOf(node.props.children)} `;
    return '';
}
