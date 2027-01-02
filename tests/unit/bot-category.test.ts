import { describe, expect, it, vi } from 'vitest';
import { findPlace } from '../../supabase/functions/discord-league/server';

// Which Discord category the bot makes league channels in.
const place = (...names: string[]) => findPlace(async (_method, path) => (path === '/users/@me/guilds'
    ? [{ id: '1' }]
    : [{ id: '2', type: 0, name: 'fantasy-test' }, ...names.map((name, i) => ({ id: String(10 + i), type: 4, name }))]));

describe('the category for new league channels', () => {
    it('is the fourth one, whatever the total says', async () => {
        expect((await place('Fantasy Leagues 1/4', 'Fantasy Leagues 3/4', 'Fantasy Leagues 4/4')).categoryId).toBe('12');
        expect((await place('Fantasy Leagues 3/5', '✨ Fantasy Leagues 4/5')).categoryId).toBe('11');
    });
    it('is never another one', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect((await place('Fantasy', 'Fantasy Leagues 3/4', 'Fantasy Leagues 14/20')).categoryId).toBeNull();
        expect((await place('Fantasy Leagues 4/4', 'Fantasy Leagues 4/5')).categoryId).toBeNull();
        warn.mockRestore();
    });
});
