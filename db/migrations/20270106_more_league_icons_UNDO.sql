-- Leagues using one of the two go back to the star.
update public.leagues set league_icon = 'star' where league_icon in ('bars', 'floor');
alter table public.leagues drop constraint if exists leagues_league_icon_check;
alter table public.leagues add constraint leagues_league_icon_check check (league_icon in (
    'acc', 'beam', 'big-12', 'big-ten', 'books', 'butterfly', 'coins', 'confetti',
    'crown', 'dice-three', 'evergreen-tree', 'exam', 'fast-forward', 'fire', 'gem', 'gift',
    'globe', 'graduation-cap', 'hair-bow', 'hand-peace', 'heart', 'leotard', 'lightning', 'magic-wand',
    'medal', 'moon-stars', 'music-notes', 'palette', 'paw-print', 'perfect-10', 'rainbow', 'sec',
    'shooting-star', 'snowflake', 'sparkle', 'star', 'student', 'trophy', 'unicorn', 'vault',
    'yin-yang'
));
