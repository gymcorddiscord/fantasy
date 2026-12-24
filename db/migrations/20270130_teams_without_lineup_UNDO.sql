-- Undoes 20270130_teams_without_lineup.sql. Safe with the newer site too: the Leaderboard just stops marking teams.
drop function public.teams_without_lineup(bigint);
