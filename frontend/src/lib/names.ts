/** The longest a new league or team name can be, so it fits on one line of the league list on phones. */
export const NAME_MAX = 28;

const length = (name: string) => [...name].length;

/** Whether a new name isn't too long. */
export const nameFits = (name: string) => length(name) <= NAME_MAX;

/** What a name field holds after typing or pasting `next`. A longer name saved before the limit can stay or get shorter, not longer. */
export const limitName = (next: string, was: string) => {
    if (length(next) <= Math.max(NAME_MAX, length(was))) return next;
    return length(was) > NAME_MAX ? was : [...next].slice(0, NAME_MAX).join('');
};

/** The count under a name field. `nearLimit` leaves it out until the name gets long, for forms that have to stay short. */
export const nameCount = (name: string, nearLimit = false) => (nearLimit && length(name) < 20 ? undefined : `${length(name)}/${NAME_MAX}`);
