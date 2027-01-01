/** Nicknames and initials fans use, where the whole name is long for a phone. Only ones that can't be taken for another school: not OSU or BSU. */
const SHORT: Record<string, string> = {
    Alabama: 'Bama',
    'Arizona State': 'ASU',
    'Bowling Green': 'BGSU',
    'Central Michigan': 'CMU',
    'Eastern Michigan': 'EMU',
    'George Washington': 'GW',
    'Gustavus Adolphus': 'Gustavus',
    'Michigan State': 'MSU',
    Missouri: 'Mizzou',
    'New Hampshire': 'UNH',
    'North Carolina': 'UNC',
    'Northern Illinois': 'NIU',
    'Rhode Island College': 'RIC',
    'Sacramento State': 'Sac State',
    'San Jose State': 'SJSU',
    'Simpson College': 'Simpson',
    'Southern Utah': 'SUU',
    'West Virginia': 'WVU',
    'Western Michigan': 'WMU'
};

/** What a gymnast's row on Lineups calls the school she's up against. Her card has the whole name. */
export const shortOpponent = (name: string) => SHORT[name] ?? name;
