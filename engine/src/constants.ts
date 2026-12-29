/**
 * Game constants, board topology, and action card catalogs
 * for In the Shadow of the Emperor
 */

import { ActionCardId, CardColor, ElectorateCategory, ElectorateId, PlayerColor } from './types.js';

export const PLAYER_COLORS: PlayerColor[] = ['red', 'blue', 'yellow', 'green'];

export const PLAYER_COLOR_HEX: Record<PlayerColor, string> = {
  red: '#c0392b',
  blue: '#2980b9',
  yellow: '#d4ac0d',
  green: '#27ae60'
};

export interface ElectorateDefinition {
  id: ElectorateId;
  name: string;
  category: ElectorateCategory;
  aristocratSpacesCount: number; // 4 in Spiritual, 5 in Secular
  citySpacesCount: number;
  castleSpacesCount: number;
}

export const ELECTORATES: Record<ElectorateId, ElectorateDefinition> = {
  trier: {
    id: 'trier',
    name: 'Archdiocese of Trier',
    category: 'spiritual',
    aristocratSpacesCount: 4,
    citySpacesCount: 3,
    castleSpacesCount: 0
  },
  koln: {
    id: 'koln',
    name: 'Archdiocese of Köln',
    category: 'spiritual',
    aristocratSpacesCount: 4,
    citySpacesCount: 1,
    castleSpacesCount: 2
  },
  mainz: {
    id: 'mainz',
    name: 'Archdiocese of Mainz',
    category: 'spiritual',
    aristocratSpacesCount: 4,
    citySpacesCount: 2,
    castleSpacesCount: 1
  },
  rhein: {
    id: 'rhein',
    name: 'County Palatine of Rhein',
    category: 'secular',
    aristocratSpacesCount: 5,
    citySpacesCount: 3,
    castleSpacesCount: 0
  },
  saxony: {
    id: 'saxony',
    name: 'Duchy of Saxony',
    category: 'secular',
    aristocratSpacesCount: 5,
    citySpacesCount: 3,
    castleSpacesCount: 0
  },
  brandenburg: {
    id: 'brandenburg',
    name: 'Marquessate of Brandenburg',
    category: 'secular',
    aristocratSpacesCount: 5,
    citySpacesCount: 2,
    castleSpacesCount: 1
  },
  bohemia: {
    id: 'bohemia',
    name: 'Kingdom of Bohemia',
    category: 'secular',
    aristocratSpacesCount: 5,
    citySpacesCount: 4,
    castleSpacesCount: 1
  }
};

export interface ActionCardDefinition {
  id: ActionCardId;
  name: string;
  cost: number;
  color: CardColor; // 'blue' (son) or 'pink' (daughter)
  counts: {
    fourPlayers: number;
    threePlayers: number;
    twoPlayers: number;
  };
}

export const ACTION_CARDS: Record<ActionCardId, ActionCardDefinition> = {
  rival: {
    id: 'rival',
    name: 'Rival',
    cost: 0,
    color: 'neutral',
    counts: { fourPlayers: 1, threePlayers: 1, twoPlayers: 1 }
  },
  doctor: {
    id: 'doctor',
    name: 'Doctor',
    cost: 1,
    color: 'blue',
    counts: { fourPlayers: 3, threePlayers: 2, twoPlayers: 1 }
  },
  move: {
    id: 'move',
    name: 'Move',
    cost: 1,
    color: 'blue',
    counts: { fourPlayers: 2, threePlayers: 2, twoPlayers: 1 }
  },
  pope: {
    id: 'pope',
    name: 'Pope',
    cost: 1,
    color: 'blue',
    counts: { fourPlayers: 1, threePlayers: 1, twoPlayers: 1 }
  },
  church_influence: {
    id: 'church_influence',
    name: 'Church Influence',
    cost: 2,
    color: 'blue',
    counts: { fourPlayers: 1, threePlayers: 1, twoPlayers: 1 }
  },
  excommunication: {
    id: 'excommunication',
    name: 'Excommunication',
    cost: 1,
    color: 'blue',
    counts: { fourPlayers: 1, threePlayers: 1, twoPlayers: 1 }
  },
  indulgence: {
    id: 'indulgence',
    name: 'Indulgence',
    cost: 2,
    color: 'blue',
    counts: { fourPlayers: 1, threePlayers: 1, twoPlayers: 1 }
  },
  permit: {
    id: 'permit',
    name: 'Permit',
    cost: 3, // 3 for Baron, 5 for Couple
    color: 'pink',
    counts: { fourPlayers: 4, threePlayers: 3, twoPlayers: 2 }
  },
  ordinance: {
    id: 'ordinance',
    name: 'Ordinance',
    cost: 4,
    color: 'pink',
    counts: { fourPlayers: 3, threePlayers: 2, twoPlayers: 1 }
  },
  promotion: {
    id: 'promotion',
    name: 'Promotion',
    cost: 2,
    color: 'pink',
    counts: { fourPlayers: 1, threePlayers: 1, twoPlayers: 1 }
  },
  foreign_kings_daughter: {
    id: 'foreign_kings_daughter',
    name: "Foreign King's Daughter",
    cost: 2,
    color: 'pink',
    counts: { fourPlayers: 1, threePlayers: 1, twoPlayers: 1 }
  },
  knight: {
    id: 'knight',
    name: 'Knight',
    cost: 1,
    color: 'neutral',
    counts: { fourPlayers: 1, threePlayers: 1, twoPlayers: 1 }
  },
  gray_eminence: {
    id: 'gray_eminence',
    name: 'Gray Eminence',
    cost: 0,
    color: 'pink',
    counts: { fourPlayers: 1, threePlayers: 1, twoPlayers: 1 }
  }
};

export interface RoundReward {
  round: number;
  vp: number;
  thalers: number;
  placeEmpireCity: boolean;
  moveEmpireCity: boolean;
}

export const ROUND_TRACK_REWARDS: Record<number, RoundReward> = {
  1: { round: 1, vp: 2, thalers: 0, placeEmpireCity: true, moveEmpireCity: false },
  2: { round: 2, vp: 2, thalers: 0, placeEmpireCity: true, moveEmpireCity: false },
  3: { round: 3, vp: 2, thalers: 1, placeEmpireCity: false, moveEmpireCity: true },
  4: { round: 4, vp: 1, thalers: 2, placeEmpireCity: false, moveEmpireCity: false },
  5: { round: 5, vp: 1, thalers: 0, placeEmpireCity: false, moveEmpireCity: false }
};
