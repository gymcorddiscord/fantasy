-- Bars and floor league icons (v0.3.117). Only adds choices: every league keeps the icon it has.
-- Apply after BOTH sites have v0.3.117: older versions show a star for an icon they don't know.
alter table public.leagues drop constraint if exists leagues_league_icon_check;
alter table public.leagues add constraint leagues_league_icon_check check (league_icon in (
    'acc', 'bars', 'beam', 'big-12', 'big-ten', 'books', 'butterfly', 'coins',
    'confetti', 'crown', 'dice-three', 'evergreen-tree', 'exam', 'fast-forward', 'fire', 'floor',
    'gem', 'gift', 'globe', 'graduation-cap', 'hair-bow', 'hand-peace', 'heart', 'leotard',
    'lightning', 'magic-wand', 'medal', 'moon-stars', 'music-notes', 'palette', 'paw-print', 'perfect-10',
    'rainbow', 'sec', 'shooting-star', 'snowflake', 'sparkle', 'star', 'student', 'trophy',
    'unicorn', 'vault', 'yin-yang'
));
