/** Nicknames and initials fans use, where the whole name is long for a phone. Never plain OSU or BSU: two schools each. */
const SHORT: Record<string, string> = {
    Alabama: 'Bama',
    'Arizona State': 'ASU',
    'Bowling Green': 'BGSU',
    California: 'Cal',
    'Central Michigan': 'CMU',
    'Eastern Michigan': 'EMU',
    'George Washington': 'GW',
    'Gustavus Adolphus': 'Gustavus',
    'Illinois State': 'ISU',
    'Long Island': 'LIU',
    'Michigan State': 'MSU',
    Missouri: 'Mizzou',
    'New Hampshire': 'UNH',
    'North Carolina': 'UNC',
    'Northern Illinois': 'NIU',
    'Ohio State': 'tOSU',
    'Oregon State': 'OrSU',
    Pittsburgh: 'Pitt',
    'Rhode Island College': 'RIC',
    'Sacramento State': 'Sac State',
    'San Jose State': 'SJSU',
    'Simpson College': 'Simpson',
    'Southern Utah': 'SUU',
    "Texas Woman's": 'TWU',
    'West Virginia': 'WVU',
    'Western Michigan': 'WMU',
    'William & Mary': 'W&M'
};

/**
 * What a gymnast's row on Lineups calls the school she's up against. Her card has the whole name.
 * UW-Oshkosh is Oshkosh, and the SEC Conference meet is SEC.
 */
export const shortOpponent = (name: string) => SHORT[name] ?? name.replace(/^UW-/, '').replace(/ Conference$/, '');
