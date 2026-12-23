-- Leagues using a new icon go back to the star.
update public.leagues set league_icon = 'star' where league_icon in ('acc', 'beam', 'big-12', 'big-ten', 'gem', 'hair-bow', 'heart', 'leotard', 'lightning', 'perfect-10', 'rainbow', 'sec', 'vault');
alter table public.leagues drop constraint if exists leagues_league_icon_check;
alter table public.leagues add constraint leagues_league_icon_check check (league_icon in (
    'books', 'butterfly', 'coins', 'confetti', 'crown', 'dice-three', 'evergreen-tree', 'exam',
    'fast-forward', 'fire', 'gift', 'globe', 'graduation-cap', 'hand-peace', 'magic-wand', 'medal',
    'moon-stars', 'music-notes', 'palette', 'paw-print', 'shooting-star', 'snowflake', 'sparkle', 'star',
    'student', 'trophy', 'unicorn', 'yin-yang'
));
