-- Made-up schools, gymnasts, meets and scores. Nobody here is real.
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
insert into membership_settings (id, live_mode, test_mode) values (1, 'on', 'on');

insert into ncaa_teams (slug, name, short_name, conference, division)
select lower(s) || '-test', s || ' Testers', s, 'Conference ' || (1 + n % 3), 'Div ' || (array['I', 'II', 'III'])[1 + n % 3]
from unnest(array['Amberly', 'Birchwood', 'Cedarville', 'Dunmore', 'Eastlake', 'Fernhill', 'Glenrock', 'Hartwell', 'Ironside', 'Juniper']) with ordinality x(s, n);

-- 300 gymnasts, best first: gymnast 1 averages 9.950, the next 9.947, and so on.
insert into gymnasts (ncaa_team_id, first_name, last_name, class_year, competes_vault, competes_bars, competes_beam, competes_floor, is_all_around,
                      vault_avg, bars_avg, beam_avg, floor_avg, season_average, roster_season)
select 1 + (n - 1) % 10,
       (array['Ada', 'Bea', 'Cleo', 'Dara', 'Elsa', 'Fay', 'Gia', 'Hope', 'Ines', 'Joy', 'Kit', 'Lena', 'Mara', 'Nell', 'Opal', 'Pia', 'Rosa', 'Skye', 'Tess', 'Uma'])[1 + (n - 1) % 20],
       (array['Archer', 'Brook', 'Carver', 'Dale', 'Ellis', 'Frost', 'Grove', 'Hale', 'Ivory', 'Jarvis', 'Kerr', 'Lark', 'Marsh', 'North', 'Orchard'])[1 + (n - 1) / 20],
       (array['FR', 'SO', 'JR', 'SR'])[1 + n % 4], true, true, true, true, true,
       9.953 - n * 0.003, 9.953 - n * 0.003, 9.953 - n * 0.003, 9.953 - n * 0.003, 9.953 - n * 0.003, 2027
from generate_series(1, 300) n;

-- Weeks 1 to 12 of 2027: each school meets its neighbor on Saturday.
insert into ncaa_meets (season_year, meet_date, meet_time, name, week_number, host_team_id)
select 2027, date '2027-01-09' + (w - 1) * 7, '7:00 PM ET', 'Meet ' || w || '-' || p, w, p * 2 - 1 from generate_series(1, 12) w, generate_series(1, 5) p;
insert into ncaa_meet_teams (meet_id, ncaa_team_id)
select m.id, t from ncaa_meets m, lateral unnest(array[m.host_team_id, m.host_team_id + 1]) t;

-- 2026 scores for everyone, and 2027 scores for every week. The site hides a score until its meet date.
insert into scores (gymnast_id, event, season_year, week_number, score, meet_date, meet_name, location)
select g.id, e, y, w, round((g.season_average - ((g.id * 7 + w * 3 + ascii(e)) % 9) * 0.025)::numeric * 40) / 40,
       (case y when 2026 then date '2026-01-10' else date '2027-01-09' end) + (w - 1) * 7, 'Meet ' || w, case when w % 2 = 0 then 'home' else 'away' end
from gymnasts g, unnest(array['vault', 'bars', 'beam', 'floor']) e, unnest(array[2026, 2027]) y, generate_series(1, 6) w;
analyze;
