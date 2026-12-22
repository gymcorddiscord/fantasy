/** Puts players, leagues and teams straight into the test database, for tests that start partway through. */
import { randomUUID } from 'node:crypto';

let made = 0;
/** Unique across test files that share a database. */
const unique = () => `${process.pid.toString(36)}${(++made).toString(36)}`;

export async function addPlayer(db, name = 'Player', { member = true, admin = false } = {}) {
    const id = randomUUID();
    const displayName = `${name}-${unique()}`;
    await db.query(`insert into auth.users (id, raw_user_meta_data, raw_app_meta_data) values ($1, $2, '{"provider": "discord"}')`, [id, { full_name: displayName }]);
    await db.query(`insert into auth.identities (user_id, provider, provider_id) values ($1, 'discord', $2)`, [id, id]);
    await db.query('insert into discord_membership (user_id, is_member, checked_at) values ($1, $2, now())', [id, member]);
    if (admin) await db.query(`update profiles set role = 'admin' where id = $1`, [id]);
    return { id, name: displayName };
}

/** A league with its host as the first team. Settings use the column names in `leagues`. */
export async function addLeague(db, host, settings = {}) {
    const row = { name: `League ${unique()}`, join_code: unique().toUpperCase().slice(-12), commissioner_id: host.id, roster_size: 5, up_count: 3, count_score: 2, trade_mode: 'waiver', waiver_process_day: 'wed_2359', ...settings };
    const keys = Object.keys(row);
    const { rows } = await db.query(`insert into leagues (${keys.join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')}) returning *`, Object.values(row));
    const league = { ...rows[0], id: Number(rows[0].id) };
    league.host = await addTeam(db, league, host, 'Host Team');
    return league;
}

export async function addTeam(db, league, player, name = `Team ${unique()}`) {
    const { rows } = await db.query(`insert into league_members (league_id, user_id, team_name, team_color_1, team_color_2) values ($1, $2, $3, '#dc2626', '#f5f5fa') returning id`, [league.id, player.id, name]);
    return { id: Number(rows[0].id), name, player, leagueId: league.id };
}

export async function addGymnasts(db, team, ids) {
    for (const id of ids) await db.query('insert into roster_gymnasts (league_id, league_member_id, gymnast_id) values ($1, $2, $3)', [team.leagueId, team.id, id]);
}

export async function putUp(db, team, week, event, ids) {
    for (const id of ids) {
        await db.query('insert into lineup_selections (league_id, league_member_id, gymnast_id, event, season_year, week_number) values ($1, $2, $3, $4, 2027, $5)', [team.leagueId, team.id, id, event, week]);
    }
}

export async function roster(db, team) {
    const { rows } = await db.query('select gymnast_id from roster_gymnasts where league_member_id = $1 order by sort_order, id', [team.id]);
    return rows.map((r) => Number(r.gymnast_id));
}
