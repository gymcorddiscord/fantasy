-- Ten league icons for kinds of leagues people play (v0.3.356). Only adds choices: every league keeps the icon it has.
-- Apply BEFORE the sites get v0.3.356, or saving a league with a new icon fails. Older versions show a star for an icon they don't know.
-- If it can't get the table within 3 seconds it changes nothing: run it again.
set local lock_timeout = '3s';
alter table public.leagues drop constraint if exists leagues_league_icon_check,
    add constraint leagues_league_icon_check check (league_icon in (
    'acc', 'bars', 'beam', 'big-12', 'big-ten', 'books', 'boxing-glove', 'butterfly',
    'castle', 'cat', 'checklist', 'coins', 'confetti', 'crown', 'detective', 'dice-three',
    'dog', 'evergreen-tree', 'exam', 'fast-forward', 'ferris-wheel', 'fire', 'floor', 'gem',
    'gift', 'globe', 'graduation-cap', 'hair-bow', 'hand-peace', 'heart', 'leotard', 'lightning',
    'magic-wand', 'map-pin', 'medal', 'moon-stars', 'music-notes', 'palette', 'paw-print', 'pennant',
    'perfect-10', 'rainbow', 'sec', 'shooting-star', 'snowflake', 'sparkle', 'speedy-snail', 'star',
    'student', 'trophy', 'unicorn', 'vault', 'yin-yang'
));
