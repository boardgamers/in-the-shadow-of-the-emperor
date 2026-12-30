/**
 * Core Data Models & Types for In the Shadow of the Emperor
 * Boardgamers.space Game Engine
 */

export type PlayerColor = 'red' | 'blue' | 'yellow' | 'green';
export type LifeStage = 15 | 25 | 35 | 45;
export type AristocratSide = 'baron' | 'couple';

export type ElectorateId =
  | 'trier'
  | 'koln'
  | 'mainz'
  | 'rhein'
  | 'saxony'
  | 'brandenburg'
  | 'bohemia';

export type ElectorateCategory = 'spiritual' | 'secular';

export type CardColor = 'blue' | 'pink' | 'neutral';

export type ActionCardId =
  | 'rival'
  | 'doctor'
  | 'move'
  | 'pope'
  | 'church_influence'
  | 'excommunication'
  | 'indulgence'
  | 'permit'
  | 'ordinance'
  | 'promotion'
  | 'foreign_kings_daughter'
  | 'knight'
  | 'gray_eminence';

export interface Aristocrat {
  id: string;
  player: number;
  side: AristocratSide;
  age: LifeStage;
}

export interface Knight {
  id: string;
  player: number;
}

export interface City {
  id: string;
  player: number | 'empire';
}

export interface ElectorateState {
  id: ElectorateId;
  name: string;
  category: ElectorateCategory;
  isClosed: boolean;
  elector: Aristocrat | null;
  privilegeUsed: boolean;
  grayEminence?: Aristocrat | null;
  /**
   * Aristocrat spaces:
   * 4 spaces in Spiritual (Dioceses)
   * 5 spaces in Secular territories
   */
  aristocratSpaces: (Aristocrat | Knight | null)[];
  /**
   * City spaces vary by electorate (1 to 4)
   */
  citySpaces: (City | null)[];
  /**
   * Castle spaces vary (0 to 2) - knights here cannot be pushed out
   */
  castleSpaces: (Knight | null)[];
}

export interface PlayerState {
  id: number;
  name: string;
  color: PlayerColor;
  thalers: number; // 0 to thalerCap(player), normally 12
  victoryPoints: number;
  knightsInSupply: number; // starts at 2 (1 placed during setup, 3 total)
  baronsInSupply: number;  // starts at 3 (4 placed during setup, 7 total)
  citiesInSupply: number;  // starts at 3 (3 total)
  actionCardsInPlay: ActionCardId[]; // Cards bought in previous round, used for Phase III descendants
  actionCardsUsedThisRound: ActionCardId[]; // Cards bought in current round
  hasPassedActionPhase: boolean;
  vote: 'emperor' | 'rival' | null; // secret vote in Phase VI
  dropped?: boolean;
}

export type GamePhase =
  | 'setup'
  | 'manual_setup'
  | 'phase_1_income'
  | 'phase_2_aging'
  | 'phase_3_descendants'
  | 'phase_4_actions'
  | 'phase_5_new_electors'
  | 'phase_6_elect_emperor'
  | 'phase_7_emperor_action'
  | 'phase_8_end_of_round'
  | 'game_ended';

export interface GameLogItem {
  round: number;
  phase: GamePhase;
  player?: number;
  message: string;
  timestamp: number;
  secretFor?: number[]; // player indices who should NOT see this if hidden
  electorateId?: ElectorateId;
  setupStep?: number;
  /** 'header' marks a round/phase divider rather than a game event. */
  kind?: 'header';
}

export interface PendingDecision {
  type:
    | 'marriage_offer'
    | 'place_son'
    | 'elector_choice'
    | 'tie_break'
    | 'place_vacated_elector'
    | 'secret_vote'
    | 'excommunication_choice'
    | 'election_card_choice'
    | 'emperor_noble_choice'
    | 'dethroned_emperor_choice'
    | 'emperor_succession_choice'
    | 'emperor_city_choice'
    | 'doctor_target'
    | 'gray_eminence_choice'
    | 'move_noble_target';
  activePlayers: number[];
  data?: Record<string, unknown>;
}

export interface InitMeta {
  players: number;
  expansions: string[];
  options: Record<string, unknown>;
  seed: string;
  creator?: number;
  now?: number;
  playerNames?: Record<number, string>;
}

export type HistoryEntry =
  | {
      kind: 'move';
      player: number;
      move: Move;
      round: number;
      phase: GamePhase;
      summary: string;
      now?: number;
      secret?: boolean;
    }
  | {
      kind: 'drop';
      player: number;
      round: number;
      phase: GamePhase;
      summary: string;
      now?: number;
    };

/** What a seat has done so far that counts towards achievements. */
export interface PlayerFeats {
  /** Opponents whose Barons married the seat's Daughters, each listed once. */
  marriedInto: number[];
  /** Opponents' nobles killed with the Doctor's effect. */
  doctorKills: number;
  /** Elections won as the Rival. */
  rivalWins: number;
  /** Elections in which the seat scored for voting for the winner. */
  winningVotes: number;
  startedAsEmperor: boolean;
  wasEmperor: boolean;
  /** Lost an election as the Emperor. */
  lostThrone: boolean;
  /** Held Trier, Köln and Mainz together at the end of some round. */
  heldAllArchdioceses: boolean;
  /** Most cities, of any owner, in the electorates the seat held at the end of a round. */
  mostCitiesRuled: number;
  /** Times the Doctor's effect was used on the seat's own nobles. */
  doctorHeals: number;
  /** Times the Doctor's effect was used on opponents' nobles, deadly or not. */
  doctorHarms: number;
  /** Opponents' Emperor nobles killed with the Doctor's effect. */
  emperorKills: number;
  /** Rounds in which the seat used Indulgence. */
  indulgenceRounds: number[];
  /** Per electorate, the number of rounds the seat ended as its Elector. */
  electorRounds: Partial<Record<ElectorateId, number>>;
  /** Had the lowest score, alone or tied, at the end of round 3. */
  lastAfterRound3: boolean;
  /** Elections lost as the Rival. */
  rivalLosses: number;
  /** Won the throne as the Rival in the final round. */
  wonThroneInFinalRound: boolean;
  /** Had knights on three castles at the same time. */
  heldThreeCastles: boolean;
  /** Most of the seat's nobles to die in one Aging phase. */
  mostAgingDeaths: number;
  /** Ended a round with their Gray Eminence as an Elector. */
  grayEminenceElector: boolean;
}

export interface GameData {
  round: number; // 1 to 5
  phase: GamePhase;
  players: PlayerState[];
  electorates: Record<ElectorateId, ElectorateState>;
  emperorPlayer: number;
  emperorNoble: Aristocrat | null;
  rivalPlayer: number | null; // set if a player buys the Rival action card
  excommunicatedElectorate: ElectorateId | null;
  churchInfluenceElectorate: ElectorateId | null;
  empireCitiesInSupply: number; // 3 empire cities total
  cardSupply: Record<ActionCardId, number>; // remaining count of each card stack
  activePlayerIndex: number;
  pendingDecision: PendingDecision | null;
  /** Phase III: children the active player has resolved so far, while more remain. */
  childrenResolved?: number;
  /** Phase III: ids of Barons that declined a Daughter of the active player's current birth. */
  declinedBarons?: string[];
  /** Phase III: seat where the phase ends, set only if the Emperor who started it dropped. */
  descendantsEndSeat?: number;
  log: GameLogItem[];
  /** Counter for deterministic piece ids. */
  pieceCounter?: number;
  options: Record<string, unknown>;
  seed: string;
  setupStep?: number;
  setupTurn?: number;
  setupOrder?: number[];
  cancelled?: boolean;
  /** Per seat, for achievements. Missing in games started before they existed. */
  feats?: PlayerFeats[];
  initMeta?: InitMeta;
  history?: HistoryEntry[];
  /** Standalone starting snapshot for analysis scenarios (used by replay inside analysis). */
  scenarioBase?: GameData;
  /** Internal same-seat undo & live-update state (stripped before sending to viewers). */
  _pendingMoves?: HistoryEntry[];
  _undo?: UndoSnapshot[];
  _moveDepth?: number;
  _maxMoveDepth?: number;
  _timeIncrements?: number[];
  _liveUpdate?: boolean;
  /** Stripped viewer flag indicating which seat (if any) can currently send `{ type: 'undo' }`. */
  _canUndoPlayer?: number;
}

export interface UndoSnapshot {
  player: number;
  logLength: number;
  state: Record<string, unknown>;
}

// ==========================================
// Player Moves & Actions
// ==========================================

export type Move =
  // Setup moves
  | { type: 'setup_place_emperor_city'; electorate: ElectorateId; spaceIndex: number }
  | { type: 'setup_place_noble'; electorate: ElectorateId; spaceType: 'elector' | 'aristocrat' | 'castle'; spaceIndex: number }

  // Phase IV: Actions
  | { type: 'buy_action_card'; cardId: ActionCardId; targetData?: Record<string, unknown> }
  | { type: 'use_privilege'; electorate: ElectorateId; targetData?: Record<string, unknown> }
  | { type: 'place_or_move_knight'; from?: { electorate: ElectorateId; spaceType: 'aristocrat' | 'castle'; spaceIndex: number }; to: { electorate: ElectorateId; spaceType: 'aristocrat' | 'castle'; spaceIndex: number } }
  | { type: 'pass_action_phase' }

  // Phase III: Descendants
  | { type: 'propose_marriage'; targetPlayer: number; electorate: ElectorateId; spaceIndex: number }
  | { type: 'respond_marriage'; accept: boolean }
  | { type: 'send_to_convent' }
  | { type: 'place_son'; electorate: ElectorateId; spaceIndex: number }

  // Phase V: Electors
  | { type: 'select_elector'; electorate: ElectorateId; spaceIndex: number }
  | { type: 'tie_break_elector'; electorate: ElectorateId; chosenPlayer: number }
  | { type: 'tie_break_select_noble'; electorate: ElectorateId; spaceIndex: number }
  | { type: 'place_vacated_elector'; electorate: ElectorateId; spaceIndex: number }
  | { type: 'place_gray_eminence'; electorate: ElectorateId }

  // Phase VI: Emperor Election
  | { type: 'cast_vote'; vote: 'emperor' | 'rival' }
  | { type: 'select_election_card_target'; electorate: ElectorateId }
  | { type: 'select_new_emperor_noble'; electorate: ElectorateId; spaceIndex?: number; grayEminence?: boolean }
  | { type: 'place_dethroned_emperor'; electorate: ElectorateId; spaceIndex: number }
  | { type: 'select_emperor_successor'; electorate: ElectorateId; spaceIndex?: number; grayEminence?: boolean }

  // Phase VII: Emperor Actions
  | { type: 'emperor_place_city'; electorate: ElectorateId; spaceIndex: number }
  | { type: 'emperor_move_city'; from: { electorate: ElectorateId; spaceIndex: number }; to: { electorate: ElectorateId; spaceIndex: number } }

  // Same-seat consecutive move undo (when keeping turn control)
  | { type: 'undo' };
