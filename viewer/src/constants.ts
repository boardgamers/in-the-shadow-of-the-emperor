import type { ActionCardId, ElectorateId, GamePhase, PlayerColor } from './types.js';

export const PLAYER_HEX: Record<PlayerColor, string> = {
  red: '#e11d48',
  blue: '#2563eb',
  yellow: '#eab308',
  green: '#16a34a'
};

export const PLAYER_BG_TINT: Record<PlayerColor, string> = {
  red: 'rgba(225, 29, 72, 0.15)',
  blue: 'rgba(37, 99, 235, 0.15)',
  yellow: 'rgba(234, 179, 8, 0.15)',
  green: 'rgba(22, 163, 74, 0.15)'
};

export const ELECTORATE_NAMES: Record<ElectorateId, string> = {
  trier: 'Trier (Spiritual)',
  koln: 'Köln (Spiritual)',
  mainz: 'Mainz (Spiritual)',
  rhein: 'County Palatine of Rhein (Secular)',
  saxony: 'Saxony (Secular)',
  brandenburg: 'Brandenburg (Secular)',
  bohemia: 'Bohemia (Secular)'
};

export const ELECTORATE_SHORT_NAMES: Record<ElectorateId, string> = {
  trier: 'Trier',
  koln: 'Köln',
  mainz: 'Mainz',
  rhein: 'Rhein',
  saxony: 'Saxony',
  brandenburg: 'Brandenburg',
  bohemia: 'Bohemia'
};

export const PRIVILEGE_DESCRIPTIONS: Record<ElectorateId, string> = {
  trier: 'Buy an exhausted Phase IV action card from the supply by paying its cost, then use it immediately.',
  koln: 'Take a free Doctor action: reduce the age of one of your nobles by 10 years, or increase an opponent’s noble by 10 years.',
  mainz: 'Gain 1 Victory Point.',
  rhein: 'Place a free Baron (age 15) in any open electorate. A knight can only be pushed if that electorate has no empty aristocrat spaces.',
  saxony: 'Gain 2 Thalers during the income phase while you control Saxony’s elector.',
  brandenburg: 'Take the Gray Eminence card and use its action during Phase V.',
  bohemia: 'Your elector contributes 2 votes instead of 1 in the Emperor election.'
};

export interface CardUIDefinition {
  id: ActionCardId;
  name: string;
  cost: number;
  color: 'blue' | 'pink' | 'neutral';
  colorLabel: string;
  description: string;
  tooltip: string;
}

export const CARD_UI_DATA: Record<ActionCardId, CardUIDefinition> = {
  rival: {
    id: 'rival',
    name: 'Rival',
    cost: 0,
    color: 'neutral',
    colorLabel: 'Neutral',
    description: 'Challenge Emperor for crown in Phase VI',
    tooltip: 'Cost: $0. Becomes Rival; ends your action phase immediately. An Emperor Election will be held in Phase VI.'
  },
  doctor: {
    id: 'doctor',
    name: 'Doctor',
    cost: 1,
    color: 'blue',
    colorLabel: 'Son (Blue)',
    description: 'De-age own noble (-10 yrs) or age opponent (+10 yrs)',
    tooltip: 'Cost: $1. Reduce the age of your own noble by 10 (min 15), or increase the age of an opponent noble by 10 (dies if > 45).'
  },
  move: {
    id: 'move',
    name: 'Move',
    cost: 1,
    color: 'blue',
    colorLabel: 'Son (Blue)',
    description: 'Move an aristocrat to an empty space in another electorate',
    tooltip: 'Cost: $1. Move one of your nobles to an empty aristocrat space in another electorate (can push knights).'
  },
  pope: {
    id: 'pope',
    name: 'Pope',
    cost: 1,
    color: 'blue',
    colorLabel: 'Son (Blue)',
    description: 'Gain 1 vote in the Emperor election. This vote is not associated with an electorate',
    tooltip: 'Cost: $1. Gain 1 extra vote (not tied to any electorate) in the Emperor Election (Phase VI), if one is held this round.'
  },
  church_influence: {
    id: 'church_influence',
    name: 'Church Influence',
    cost: 2,
    color: 'blue',
    colorLabel: 'Son (Blue)',
    description: 'Choose an Archdiocese; matching aristocrats and knights add votes for its elector',
    tooltip: 'Cost: $2. Before the Emperor election, choose an Archdiocese. Each aristocrat and knight matching its elector’s color adds a vote for that elector’s owner.'
  },
  excommunication: {
    id: 'excommunication',
    name: 'Excommunication',
    cost: 1,
    color: 'blue',
    colorLabel: 'Son (Blue)',
    description: 'A secular electorate is excluded from the Emperor election',
    tooltip: 'Cost: $1. Before the Emperor Election (Phase VI), choose a secular electorate; its elector does not vote.'
  },
  indulgence: {
    id: 'indulgence',
    name: 'Indulgence',
    cost: 2,
    color: 'blue',
    colorLabel: 'Son (Blue)',
    description: 'Gain 1 Victory Point immediately',
    tooltip: 'Cost: $2. Immediately scores +1 VP for your player.'
  },
  permit: {
    id: 'permit',
    name: 'Permit',
    cost: 3, // 3 for Baron, 5 for Couple
    color: 'pink',
    colorLabel: 'Daughter (Pink)',
    description: 'Place Baron ($3) or Couple ($5) (age 15) in any electorate',
    tooltip: 'Cost: $3 (Baron) or $5 (Couple). Place a new noble at age 15 in any electorate aristocrat space.'
  },
  ordinance: {
    id: 'ordinance',
    name: 'Ordinance',
    cost: 4,
    color: 'pink',
    colorLabel: 'Daughter (Pink)',
    description: 'Found a city on an empty city space (+1 or +2 VP)',
    tooltip: 'Cost: $4. Place a city from your supply on an empty city space. 1st & 2nd city score 1 VP, 3rd city scores 2 VP.'
  },
  promotion: {
    id: 'promotion',
    name: 'Promotion',
    cost: 2,
    color: 'pink',
    colorLabel: 'Daughter (Pink)',
    description: 'Promote your knight to Baron (age 15)',
    tooltip: 'Cost: $2. Replace one of your knights on an aristocrat space with a new Baron (age 15).'
  },
  foreign_kings_daughter: {
    id: 'foreign_kings_daughter',
    name: 'Foreign Princess',
    cost: 2,
    color: 'pink',
    colorLabel: 'Daughter (Pink)',
    description: 'Flip your Baron into a Couple (same age & space)',
    tooltip: 'Cost: $2. Marry your Baron to a Foreign King’s Daughter, flipping it to a Couple (doubling its power).'
  },
  knight: {
    id: 'knight',
    name: 'Knight',
    cost: 1,
    color: 'neutral',
    colorLabel: 'Neutral',
    description: 'Recruit a knight to an empty aristocrat or castle space',
    tooltip: 'Cost: $1. Place a knight from your supply on an empty aristocrat or castle space.'
  },
  gray_eminence: {
    id: 'gray_eminence',
    name: 'Gray Eminence',
    cost: 0,
    color: 'pink',
    colorLabel: 'Daughter (Pink)',
    description: 'Secret political influence (Brandenburg privilege)',
    tooltip: 'Special card obtainable via Brandenburg privilege.'
  }
};

/** Rules summary for each round phase, shown when hovering the "Playing a turn" scroll. */
export const PHASE_SUMMARIES: Partial<Record<GamePhase, string[]>> = {
  phase_1_income: [
    'Each player gains 6 thalers + 1 per own city.',
    'Electors also gain 1 per other player’s city in their electorate.',
    'Saxony’s elector gains 2 more.',
    'Thalers are capped at 12.'
  ],
  phase_2_aging: [
    'Every aristocrat on the board and the Emperor ages 10 years (15 → 25 → 35 → 45).',
    'Aristocrats already at 45 die and return to their owner’s supply.',
    'If the Emperor dies, a new Emperor is chosen.'
  ],
  phase_3_descendants: [
    'In turn order, compare the blue and pink action cards each player bought last round.',
    'More blue: a Son (Baron, age 15) is placed on an aristocrat space.',
    'Otherwise: a Daughter may marry another player’s Baron (making a Couple) or enter a convent (+1 thaler).',
    'Only neutral cards: no descendant.'
  ],
  phase_4_actions: [
    'In turn order, take one action at a time: buy an action card, place or move knights, build cities, use an elector’s privilege…',
    'Repeat until you pass. Once everyone has passed, the phase ends.',
    'Taking the Rival card ends your phase immediately.'
  ],
  phase_5_new_electors: [
    'In each electorate, the player with the most power (knights, Barons 1, Couples 2, cities) takes the elector seat.',
    'The Emperor breaks ties. Spiritual electorates only accept Barons.',
    'A new elector scores 2 VP. Mainz’s elector scores 1 VP.'
  ],
  phase_6_elect_emperor: [
    'Only if a player took the Rival card.',
    'Each elector secretly votes for the Emperor or the Rival (Bohemia has 2 votes; the Pope adds 1).',
    'The Rival needs strictly more votes to win. Everyone who backed the winner scores 1 VP. The victor himself takes no victory points.'
  ],
  phase_7_emperor_action: [
    'The Emperor collects this round’s reward on the Holy Roman Empire track (VP and thalers).',
    'Rounds 1–2: place an Empire City. Round 3: move one.'
  ],
  phase_8_end_of_round: [
    'Cards bought this round are kept for next round’s descendants, and the card supply is refilled.',
    'Privileges reset and the round marker moves on.',
    'After round 5 the game ends: most VP wins.'
  ]
};

export const PHASE_TITLES: Record<GamePhase, { title: string; subtitle: string; icon: string }> = {
  setup: {
    title: 'Game Setup',
    subtitle: 'Initial placement of nobles and cities',
    icon: '⚙️'
  },
  manual_setup: {
    title: 'Manual Setup',
    subtitle: 'Players take turns placing their starting pieces',
    icon: '⚙️'
  },
  phase_1_income: {
    title: 'Phase I: Income',
    subtitle: 'Collecting thalers from cities and baseline allowance (max 12)',
    icon: '💰'
  },
  phase_2_aging: {
    title: 'Phase II: Aging',
    subtitle: 'All aristocrats age by 10 years (age 45 nobles pass away)',
    icon: '⏳'
  },
  phase_3_descendants: {
    title: 'Phase III: Descendants',
    subtitle: 'Birth of Sons (Blue > Pink) and Daughters (Pink ≥ Blue)',
    icon: '👶'
  },
  phase_4_actions: {
    title: 'Phase IV: Actions',
    subtitle: 'Take actions: buy cards, deploy knights, use privileges, or pass',
    icon: '⚔️'
  },
  phase_5_new_electors: {
    title: 'Phase V: New Electors',
    subtitle: 'Highest power nobles claim elector seats (+2 VP)',
    icon: '👑'
  },
  phase_6_elect_emperor: {
    title: 'Phase VI: Emperor Election',
    subtitle: 'Electors cast secret votes if a Rival has arisen',
    icon: '🗳️'
  },
  phase_7_emperor_action: {
    title: 'Phase VII: Emperor Action',
    subtitle: 'Emperor receives round track rewards and builds/moves Empire cities',
    icon: '🏛️'
  },
  phase_8_end_of_round: {
    title: 'Phase VIII: End of Round',
    subtitle: 'Maintenance, card supply replenishment, and round progression',
    icon: '📜'
  },
  game_ended: {
    title: 'Game Over',
    subtitle: 'Final scoring complete! Hail the victorious dynasty!',
    icon: '🏆'
  }
};
