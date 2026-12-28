/**
 * Main BGS Engine Contract for In the Shadow of the Emperor
 * 
 * This is the entry point that Boardgamers.space calls.
 * All named exports here form the engine API.
 */

import { ELECTORATES, PLAYER_COLORS, ACTION_CARDS } from './constants.js';
import { initializeGame } from './setup.js';
import { executeIncomePhase } from './phases/income.js';
import { executeAgingPhase } from './phases/aging.js';
import { handleEmperorSuccessionMove } from './phases/aging.js';
import { executeDescendantsPhase, handleDescendantMove } from './phases/descendants.js';
import { handleActionMove, startActionPhase } from './phases/actions.js';
import { executeNewElectorsPhase, getEligibleElectorChoices, logDisplacedElector, placeGrayEminence, relocateDisplacedElector, selectNewElector } from './phases/electors.js';
import { executeEmperorElection, getPendingVoters, handleElectionMove, isElectionNeeded } from './phases/emperor-election.js';
import { executeEmperorAction, handleEmperorActionMove } from './phases/emperor-action.js';
import { executeEndOfRound } from './phases/end-of-round.js';
import type { Aristocrat, GameData, Move, GamePhase, ElectorateId } from './types.js';
import { addLog, describeNoble, joinNames, logPhaseStart, noEligibleElectorReason, logTime, withClock, type ClockContext } from './log.js';

// ==========================================
// Required BGS Engine Exports
// ==========================================

/**
 * Creates the initial game state.
 */
export function init(
  players: number,
  expansions: string[],
  options: Record<string, unknown>,
  seed: string,
  creator?: number,
  context?: ClockContext
): GameData {
  return withClock(context, () => initGame(players, options, seed));
}

function initGame(players: number, options: Record<string, unknown>, seed: string): GameData {
  const data = initializeGame(players, options, seed);

  if (options.setupMode === 'manual') {
    data.phase = 'manual_setup';
    data.setupStep = -1;
    data.setupTurn = 0;
    data.setupOrder = [data.emperorPlayer, ...data.players.map(p => p.id).filter(id => id !== data.emperorPlayer)];
    const emperor = data.players[data.emperorPlayer];
    data.emperorNoble = { id: 'noble-emperor-start', player: emperor.id, side: 'baron', age: 45 };
    emperor.baronsInSupply--;
    data.activePlayerIndex = emperor.id;
    data.log.push({ round: 1, phase: 'manual_setup', player: emperor.id, message: `Manual setup begins. ${emperor.name} placed a 45-year-old Baron on the throne.`, timestamp: logTime() });
    return data;
  }
  
  // Place starting pieces for each player
  placeStartingPieces(data);
  
  // The preparation represents phases I to III of the first round.
  // Thus, the first round begins directly with Phase IV: Actions!
  data.phase = 'phase_4_actions';
  data.log.push({
    round: 1,
    phase: 'phase_4_actions',
    message: 'Setup complete. All players start with 7 thalers. Round 1 begins.',
    kind: 'header',
    timestamp: logTime()
  });
  
  // Initialize Phase IV for active player
  advanceAutomaticPhases(data);
  
  return data;
}

/**
 * Execute a move by a player. Throws if invalid.
 */
export function move(data: GameData, playerMove: Move, player: number, context?: ClockContext): GameData {
  return withClock(context, () => applyMove(data, playerMove, player));
}

function applyMove(data: GameData, playerMove: Move, player: number): GameData {
  // Validate it's this player's turn (or they're in the active set)
  const current = currentPlayer(data);
  if (current === undefined) {
    throw new Error('Game has ended, no moves allowed.');
  }
  const activePlayers = Array.isArray(current) ? current : [current];
  if (!activePlayers.includes(player)) {
    throw new Error(`It is not player ${player}'s turn. Active: [${activePlayers}]`);
  }

  // Succession can be chosen while the game is paused in any phase.
  if (data.pendingDecision?.type === 'emperor_succession_choice') {
    handleEmperorSuccessionMove(data, playerMove, player);
  } else switch (data.phase) {
    case 'manual_setup':
      handleManualSetupMove(data, playerMove, player);
      break;
    case 'phase_3_descendants':
      handleDescendantMove(data, playerMove, player);
      break;

    case 'phase_4_actions':
      handleActionMove(data, playerMove, player);
      break;

    case 'phase_5_new_electors':
      // Elector selection when there's a pending decision (tie-break or vacated elector)
      if (data.pendingDecision?.type === 'gray_eminence_choice' && playerMove.type === 'place_gray_eminence') {
        placeGrayEminence(data, playerMove.electorate, player);
        data.pendingDecision = null;
        break;
      }
      handleElectorMove(data, playerMove, player);
      break;

    case 'phase_6_elect_emperor':
      handleElectionMove(data, playerMove, player);
      break;

    case 'phase_7_emperor_action':
      handleEmperorActionMove(data, playerMove, player);
      break;

    default:
      throw new Error(`No player moves expected during phase: ${data.phase}`);
  }

  // After each move, try to advance automatic phases
  advanceAutomaticPhases(data);

  return data;
}

/**
 * Returns whether the game has ended.
 */
export function ended(data: GameData): boolean {
  return data.phase === 'game_ended';
}

/**
 * Returns the score (VP) of each player.
 */
export function scores(data: GameData): number[] {
  return data.players.map(p => p.victoryPoints);
}

/**
 * Returns the current active player(s).
 */
export function currentPlayer(data: GameData): number | number[] | undefined {
  if (data.phase === 'game_ended') return undefined;

  // If there's a pending decision, those players are active
  if (data.pendingDecision) {
    const active = data.pendingDecision.activePlayers;
    return active.length === 1 ? active[0] : active;
  }

  // Phase-specific active player logic
  switch (data.phase) {
    case 'manual_setup':
      return data.activePlayerIndex;
    case 'phase_4_actions':
      return data.activePlayerIndex;

    case 'phase_6_elect_emperor': {
      const pendingVoters = getPendingVoters(data);
      return pendingVoters.length === 1 ? pendingVoters[0] : pendingVoters;
    }

    case 'phase_7_emperor_action':
      return data.emperorPlayer;

    case 'phase_3_descendants':
      return data.activePlayerIndex;

    default:
      // Automatic phases — no player action needed
      return undefined;
  }
}

function handleManualSetupMove(data: GameData, playerMove: Move, player: number): void {
  if (data.setupStep === -1) {
    if (playerMove.type !== 'emperor_place_city' || player !== data.emperorPlayer) {
      throw new Error('The Emperor must place an Empire City before manual setup continues.');
    }
    const electorate = data.electorates[playerMove.electorate];
    if (!electorate || electorate.isClosed || electorate.citySpaces[playerMove.spaceIndex] !== null) {
      throw new Error('Choose an empty city space in an open electorate.');
    }
    if (data.empireCitiesInSupply <= 0) throw new Error('No Empire City remains in supply.');
    electorate.citySpaces[playerMove.spaceIndex] = { id: 'city-empire-start', player: 'empire' };
    data.empireCitiesInSupply--;
    data.log.push({ round: 1, phase: 'manual_setup', player, message: `${data.players[player].name} placed an Empire City in ${electorate.name}.`, timestamp: logTime() });
    data.setupStep = 0;
    data.setupTurn = 1;
    data.activePlayerIndex = (data.setupOrder ?? [])[1];
    return;
  }
  if (playerMove.type !== 'setup_place_noble') throw new Error('Place the indicated starting piece on the board.');
  const stage = data.setupStep ?? 0;
  const order = data.setupOrder ?? [];
  const turn = data.setupTurn ?? 0;
  const isFirstRound = stage === 0;
  const isKnight = stage === 4;
  const config = [null, { side: 'couple' as const, age: 35 as const }, { side: 'baron' as const, age: 25 as const }, { side: 'couple' as const, age: 15 as const }][stage];
  if (isFirstRound && player === data.emperorPlayer) throw new Error('The Emperor already placed the Baron on the throne.');
  const electorate = data.electorates[playerMove.electorate];
  if (!electorate || electorate.isClosed) throw new Error('Choose an open electorate.');
  if (isFirstRound) {
    if (playerMove.spaceType !== 'elector' || electorate.elector || playerMove.spaceIndex !== 0) throw new Error('Choose an empty elector space.');
    electorate.elector = { id: `noble-${player}-elector`, player, side: 'baron', age: 45 };
    data.players[player].baronsInSupply--;
  } else if (isKnight) {
    if (playerMove.spaceType === 'aristocrat') {
      if (electorate.aristocratSpaces[playerMove.spaceIndex] !== null) throw new Error('Choose an empty aristocrat space.');
      electorate.aristocratSpaces[playerMove.spaceIndex] = { id: `knight-${player}-setup`, player };
    } else if (playerMove.spaceType === 'castle') {
      if (electorate.castleSpaces[playerMove.spaceIndex] !== null) throw new Error('Choose an empty castle space.');
      electorate.castleSpaces[playerMove.spaceIndex] = { id: `knight-${player}-setup`, player };
    } else throw new Error('Knights may be placed on aristocrat or castle spaces.');
    data.players[player].knightsInSupply--;
  } else {
    if (!config || playerMove.spaceType !== 'aristocrat' || electorate.aristocratSpaces[playerMove.spaceIndex] !== null) throw new Error('Choose an empty aristocrat space.');
    electorate.aristocratSpaces[playerMove.spaceIndex] = { id: `noble-${player}-${config.side}-${config.age}`, player, ...config };
    data.players[player].baronsInSupply--;
  }
  data.log.push({ round: 1, phase: 'manual_setup', player, setupStep: stage, electorateId: electorate.id, message: `${data.players[player].name} placed ${isKnight ? 'a knight' : `a ${config?.age ?? 45}-year-old ${config?.side === 'couple' ? 'Couple' : 'Baron'}${isFirstRound ? ' as Elector' : ''}`} in ${electorate.name}.`, timestamp: logTime() });
  let nextTurn = turn + 1;
  if (nextTurn >= order.length) { nextTurn = 0; data.setupStep = stage + 1; }
  data.setupTurn = nextTurn;
  if ((data.setupStep ?? 0) > 4) {
    data.setupStep = undefined; data.setupTurn = undefined; data.setupOrder = undefined;
    data.activePlayerIndex = data.emperorPlayer;
    data.phase = 'phase_4_actions';
    data.log.push({ round: 1, phase: 'phase_4_actions', message: 'Setup complete. Round 1 begins.', timestamp: logTime(), kind: 'header' });
    advanceAutomaticPhases(data);
    return;
  }
  data.activePlayerIndex = order[nextTurn];
}

/**
 * Handle a dropped player (quit or timeout).
 */
export function dropPlayer(data: GameData, player: number, context?: ClockContext): GameData {
  return withClock(context, () => applyDropPlayer(data, player));
}

function applyDropPlayer(data: GameData, player: number): GameData {
  // Remove all the player's pieces from the board
  for (const electorate of Object.values(data.electorates)) {
    // Remove from elector slot
    if (electorate.elector && electorate.elector.player === player) {
      electorate.elector = null;
    }
    // Remove from aristocrat spaces
    for (let i = 0; i < electorate.aristocratSpaces.length; i++) {
      const piece = electorate.aristocratSpaces[i];
      if (piece && ('player' in piece) && piece.player === player) {
        electorate.aristocratSpaces[i] = null;
      }
    }
    // Remove from castle spaces
    for (let i = 0; i < electorate.castleSpaces.length; i++) {
      const knight = electorate.castleSpaces[i];
      if (knight && knight.player === player) {
        electorate.castleSpaces[i] = null;
      }
    }
    // Remove cities
    for (let i = 0; i < electorate.citySpaces.length; i++) {
      const city = electorate.citySpaces[i];
      if (city && city.player === player) {
        electorate.citySpaces[i] = null;
      }
    }
  }

  // Remove emperor noble if owned by dropped player
  if (data.emperorNoble && data.emperorNoble.player === player) {
    data.emperorNoble = null;
  }

  // If this player was the emperor, transfer to next player
  if (data.emperorPlayer === player) {
    data.emperorPlayer = (player + 1) % data.players.length;
  }

  // If this player had a pending decision, skip it
  if (data.pendingDecision && data.pendingDecision.activePlayers.includes(player)) {
    data.pendingDecision.activePlayers = data.pendingDecision.activePlayers.filter(p => p !== player);
    if (data.pendingDecision.activePlayers.length === 0) {
      data.pendingDecision = null;
    }
  }

  // Mark player as having passed in action phase
  data.players[player].hasPassedActionPhase = true;

  data.log.push({
    round: data.round,
    phase: data.phase,
    player,
    message: `${data.players[player].name} dropped from the game.`,
    timestamp: logTime()
  });

  // Try to advance if the game was waiting on this player
  advanceAutomaticPhases(data);

  return data;
}

/**
 * Returns the length of the game log.
 */
export function logLength(data: GameData): number {
  return data.log.length;
}

/**
 * Returns a log slice for a player's viewer.
 */
export function logSlice(
  data: GameData,
  options?: { player?: number; start?: number; end?: number }
): unknown {
  const start = options?.start ?? 0;
  const end = options?.end ?? data.log.length;
  const playerIdx = options?.player;

  let entries = data.log.slice(start, end);

  // Filter out secret entries not meant for this player
  if (playerIdx !== undefined) {
    entries = entries.filter(entry => {
      if (!entry.secretFor) return true;
      return !entry.secretFor.includes(playerIdx);
    });
  }

  return {
    log: entries,
  };
}

// ==========================================
// Optional BGS Engine Exports
// ==========================================

/**
 * Returns the current round number.
 */
export function round(data: GameData): number {
  return data.round;
}

/**
 * Strip secret information before sending to a player's viewer.
 */
export function stripSecret(data: GameData, player?: number): unknown {
  // Deep clone to avoid mutating
  const clone = JSON.parse(JSON.stringify(data)) as GameData;

  // Hide other players' secret votes during Phase VI
  if (clone.phase === 'phase_6_elect_emperor') {
    for (const p of clone.players) {
      if (player === undefined || p.id !== player) {
        p.vote = null;
      }
    }
  }

  return clone;
}

// ==========================================
// Internal Helpers
// ==========================================

/**
 * Place starting pieces on the board according to the rules.
 * Each player starts with aristocrats spread across the electorates.
 */
function placeStartingPieces(data: GameData): void {
  const openElectorates = Object.values(data.electorates).filter(e => !e.isClosed);

  // Randomize the starting elector locations from the game seed. Keep the
  // general electorate order unchanged for the rest of the starting pieces.
  let randomState = 2166136261;
  for (let i = 0; i < data.seed.length; i++) {
    randomState ^= data.seed.charCodeAt(i);
    randomState = Math.imul(randomState, 16777619);
  }
  randomState >>>= 0;
  const nextRandom = (): number => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState / 0x100000000;
  };
  const shuffledElectorates = [...openElectorates];
  for (let i = shuffledElectorates.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom() * (i + 1));
    [shuffledElectorates[i], shuffledElectorates[j]] = [shuffledElectorates[j], shuffledElectorates[i]];
  }

  // Starting layout:
  // - The Emperor gets a Baron on the throne
  // - Each other player gets one Baron (age 45) in a randomly selected electorate
  // - Starting nobles and knights are placed into the least crowded electorates

  // 1. The Emperor places one Baron (age 45) on the throne.
  // Each other player places one Baron (age 45) on an empty elector space.
  const emperor = data.players[data.emperorPlayer];
  data.emperorNoble = {
    id: `noble-emperor-start`,
    player: emperor.id,
    side: 'baron',
    age: 45
  };
  emperor.baronsInSupply--;

  for (const player of data.players) {
    if (player.id !== data.emperorPlayer) {
      const electorate = shuffledElectorates[data.players.filter(p => p.id !== data.emperorPlayer).indexOf(player)];
      electorate.elector = {
        id: `noble-${player.id}-elector`,
        player: player.id,
        side: 'baron',
        age: 45
      };
      player.baronsInSupply--;
    }
  }

  // 2. Each player places:
  // - 1 Couple (age 35) on an empty aristocrat space
  // - 1 Baron (age 25) on an empty aristocrat space
  // - 1 Couple (age 15) on an empty aristocrat space
  // - 1 Knight on an empty aristocrat space
  const initialNobles: { side: 'baron' | 'couple'; age: 15 | 25 | 35 }[] = [
    { side: 'couple', age: 35 },
    { side: 'baron', age: 25 },
    { side: 'couple', age: 15 }
  ];

  for (const nobleConfig of initialNobles) {
    const placementOrder = [...data.players];
    for (let i = placementOrder.length - 1; i > 0; i--) {
      const j = Math.floor(nextRandom() * (i + 1));
      [placementOrder[i], placementOrder[j]] = [placementOrder[j], placementOrder[i]];
    }
    for (const player of placementOrder) {
      const electorate = chooseLeastCrowdedElectorate(openElectorates, player.id, nextRandom);
      if (!electorate) continue;
      const emptySlot = electorate.aristocratSpaces.findIndex(s => s === null);
      if (emptySlot !== -1) {
        electorate.aristocratSpaces[emptySlot] = {
          id: `noble-${player.id}-${nobleConfig.side}-${nobleConfig.age}`,
          player: player.id,
          side: nobleConfig.side,
          age: nobleConfig.age
        };
        player.baronsInSupply--;
      }
    }
  }

  // 3. Each player places 1 Knight in an aristocrat space (never a castle).
  const knightOrder = [...data.players];
  for (let i = knightOrder.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom() * (i + 1));
    [knightOrder[i], knightOrder[j]] = [knightOrder[j], knightOrder[i]];
  }
  for (const player of knightOrder) {
    const electorate = chooseLeastCrowdedElectorate(openElectorates, player.id, nextRandom);
    if (!electorate) continue;
    const emptyAristocrat = electorate.aristocratSpaces.findIndex(s => s === null);
    if (emptyAristocrat !== -1) {
      electorate.aristocratSpaces[emptyAristocrat] = {
        id: `knight-${player.id}-0`,
        player: player.id
      } as any;
      player.knightsInSupply--;
    }
  }

  // 4. Place 1 Empire City on first open city space
  if (data.empireCitiesInSupply > 0) {
    const electorateWithCity = openElectorates.find(e => e.citySpaces.length > 0);
    if (electorateWithCity && electorateWithCity.citySpaces[0] === null) {
      electorateWithCity.citySpaces[0] = {
        id: `city-empire-start`,
        player: 'empire'
      };
      data.empireCitiesInSupply--;
    }
  }
}

function chooseLeastCrowdedElectorate(
  electorates: GameData['electorates'][ElectorateId][],
  playerId: number,
  nextRandom: () => number
): GameData['electorates'][ElectorateId] | undefined {
  let mostEmptySpaces = -1;
  let candidates: GameData['electorates'][ElectorateId][] = [];
  for (const electorate of electorates) {
    const playerPieces = (electorate.elector?.player === playerId ? 1 : 0)
      + electorate.aristocratSpaces.filter(space => space?.player === playerId).length;
    if (playerPieces >= 2) continue;
    const emptySpaces = electorate.aristocratSpaces.filter(space => space === null).length;
    if (emptySpaces > mostEmptySpaces) {
      mostEmptySpaces = emptySpaces;
      candidates = [electorate];
    } else if (emptySpaces === mostEmptySpaces) {
      candidates.push(electorate);
    }
  }
  if (mostEmptySpaces <= 0 || candidates.length === 0) return undefined;
  return candidates[Math.floor(nextRandom() * candidates.length)];
}

/**
 * Automatically advance through phases that require no player input.
 * Stops when a phase needs player decisions.
 */
function advanceAutomaticPhases(data: GameData): void {
  // Safety limit to prevent infinite loops
  let iterations = 0;
  const MAX_ITERATIONS = 20;

  while (iterations < MAX_ITERATIONS) {
    iterations++;

    if (data.phase === 'game_ended') return;
    if (data.pendingDecision) return; // Waiting for player input

    switch (data.phase) {
      case 'phase_1_income':
        logPhaseStart(data, 'phase_1_income');
        executeIncomePhase(data);
        // Phase transitions to phase_2_aging automatically
        continue;

      case 'phase_2_aging':
        logPhaseStart(data, 'phase_2_aging');
        executeAgingPhase(data);
        // Phase transitions to phase_3_descendants automatically
        continue;

      case 'phase_3_descendants': {
        // Descendants may need player decisions (marriage offers)
        // If no pending decisions, try to auto-resolve
        logPhaseStart(data, 'phase_3_descendants');
        const needsInput = executeDescendantsPhase(data);
        if (needsInput) return; // Wait for player move
        continue;
      }

      case 'phase_4_actions': {
        // Check if all players have passed
        const allPassed = data.players.every(p => p.hasPassedActionPhase);
        if (allPassed) {
          data.phase = 'phase_5_new_electors';
          continue;
        }
        // Otherwise wait for the active player's move
        logPhaseStart(data, 'phase_4_actions');
        startActionPhase(data);
        return;
      }

      case 'phase_5_new_electors':
        logPhaseStart(data, 'phase_5_new_electors');
        executeNewElectorsPhase(data);
        if (data.pendingDecision) return; // Tie-break needed
        // Transition to Phase VI or VII
        if (isElectionNeeded(data)) {
          data.phase = 'phase_6_elect_emperor';
          data.excommunicatedElectorate = null;
          data.churchInfluenceElectorate = null;
          data.players[data.emperorPlayer].vote = 'emperor';
          data.players[data.rivalPlayer!].vote = 'rival';
          logPhaseStart(
            data,
            'phase_6_elect_emperor',
            `${data.players[data.rivalPlayer!].name} challenges Emperor ${data.players[data.emperorPlayer].name}.`
          );
          if (prepareElectionCardChoices(data)) return;

          const pendingVoters = getPendingVoters(data);

          if (pendingVoters.length > 0) {
            data.pendingDecision = {
              type: 'secret_vote',
              activePlayers: pendingVoters
            };
            return; // Wait for secret votes
          } else {
            // In a 2-player game, both have already voted
            executeEmperorElection(data);
            if (data.pendingDecision) return;
            continue;
          }
        } else {
          addLog(
            data,
            'phase_6_elect_emperor',
            `Phase VI: Imperial Election. No one took the Rival card, so Emperor ${data.players[data.emperorPlayer].name} keeps the throne without a vote.`,
            undefined,
            { kind: 'header' }
          );
          data.phase = 'phase_7_emperor_action';
        }
        continue;

      case 'phase_6_elect_emperor': {
        const pendingVoters = getPendingVoters(data);

        if (pendingVoters.length > 0) {
          data.pendingDecision = {
            type: 'secret_vote',
            activePlayers: pendingVoters
          };
          return; // Waiting for secret votes
        }

        executeEmperorElection(data);
        if (data.pendingDecision) return; // Emperor noble selection
        continue;
      }

      case 'phase_7_emperor_action':
        // If emperor has no decisions to make, auto-execute
        logPhaseStart(data, 'phase_7_emperor_action');
        executeEmperorAction(data);
        if (data.pendingDecision) return; // Emperor needs to choose
        continue;

      case 'phase_8_end_of_round':
        executeEndOfRound(data);
        // This either loops back to phase_1_income or sets game_ended
        continue;

      default:
        return; // Unknown phase, stop
    }
  }
}

function prepareElectionCardChoices(data: GameData): boolean {
  const playedCards: { cardId: 'church_influence' | 'excommunication'; owner: number }[] = [];
  for (const cardId of ['church_influence', 'excommunication'] as const) {
    const owner = data.players.find(player => player.actionCardsUsedThisRound.includes(cardId));
    if (owner) playedCards.push({ cardId, owner: owner.id });
  }

  const playerCount = data.players.length;
  playedCards.sort((a, b) => {
    const aDistance = (a.owner - data.emperorPlayer + playerCount) % playerCount;
    const bDistance = (b.owner - data.emperorPlayer + playerCount) % playerCount;
    return aDistance - bDistance;
  });

  const choices = playedCards.map(choice => {
    const eligibleElectorates = Object.values(data.electorates).filter(electorate => {
      if (electorate.isClosed) return false;
      if (choice.cardId === 'excommunication') {
        // Rulebook: any secular electorate, even one with no Elector or the buyer's own.
        // 2-player rule: a card need not be used, so never the buyer's own Elector.
        if (electorate.category !== 'secular') return false;
        return !(playerCount === 2 && electorate.elector?.player === choice.owner);
      }
      if (electorate.category !== 'spiritual') return false;
      // 2-player rule: a player may buy a card and not use it, so Church Influence
      // is never forced onto the opponent's Elector (against its own buyer).
      return !(playerCount === 2 && electorate.elector !== null && electorate.elector.player !== choice.owner);
    });
    if (eligibleElectorates.length === 0) {
      const cardName = choice.cardId === 'excommunication' ? 'Excommunication' : 'Church Influence';
      data.log.push({
        round: data.round,
        phase: 'phase_6_elect_emperor',
        player: choice.owner,
        message: playerCount === 2 && choice.cardId === 'church_influence'
          ? `${data.players[choice.owner].name} does not use the Church Influence card: every spiritual Elector belongs to ${data.players[1 - choice.owner].name}, and with 2 players a card need not be used.`
          : playerCount === 2 && choice.cardId === 'excommunication'
          ? `${data.players[choice.owner].name} does not use the Excommunication card: every secular Elector is their own, and with 2 players a card need not be used.`
          : `${data.players[choice.owner].name} could not use the ${cardName} card: no eligible electorate.`,
        timestamp: logTime()
      });
    }
    return { ...choice, electorateIds: eligibleElectorates.map(electorate => electorate.id) };
  }).filter(choice => choice.electorateIds.length > 0);

  if (choices.length === 0) return false;
  data.pendingDecision = {
    type: 'election_card_choice',
    activePlayers: [choices[0].owner],
    data: { choices, index: 0, chosenElectorates: [] }
  };
  return true;
}

/**
 * Handle elector-related moves during Phase V (tie-breaks, placements).
 */
function handleElectorMove(data: GameData, playerMove: Move, player: number): void {
  if (!data.pendingDecision) {
    throw new Error('No pending elector decision.');
  }

  switch (playerMove.type) {
    case 'select_elector': {
      const decision = data.pendingDecision;
      if (decision?.type !== 'elector_choice' || decision.activePlayers[0] !== player) {
        throw new Error('Not waiting for your elector noble selection.');
      }
      if (playerMove.electorate !== decision.data?.electorate) {
        throw new Error('Invalid electorate for elector selection.');
      }
      const electorate = data.electorates[playerMove.electorate];
      const eligibleChoices = getEligibleElectorChoices(electorate, player);
      if (!eligibleChoices.includes(playerMove.spaceIndex)) {
        throw new Error('Choose one of your eligible aristocrats for the elector seat.');
      }
      const change = selectNewElector(data, electorate, player, playerMove.spaceIndex);
      if (!change.seated) {
        throw new Error('The selected aristocrat could not become Elector.');
      }
      data.players[player].victoryPoints += 2;
      data.log.push({
        round: data.round,
        phase: 'phase_5_new_electors',
        player,
        message: `${electorate.name}: ${data.players[player].name} has the most power${typeof decision.data?.points === 'number' ? ` (${decision.data.points} PP)` : ''}; they chose their ${describeNoble(electorate.elector!)} as Elector (+2 VP).`,
        timestamp: logTime()
      });
      logDisplacedElector(data, change.displacedNote);
      if (electorate.id === 'mainz') {
        data.players[player].victoryPoints += 1;
        data.log.push({
          round: data.round,
          phase: 'phase_5_new_electors',
          player,
          message: `${data.players[player].name} gains 1 VP for holding the Mainz Elector seat.`,
          timestamp: logTime()
        });
      }
      electorate.privilegeUsed = false;
      (electorate as any).resolvedInPhase5 = true;
      data.pendingDecision = null;
      break;
    }

    case 'tie_break_elector': {
      // Emperor breaks a tie
      if (player !== data.emperorPlayer) {
        throw new Error('Only the Emperor can break elector ties.');
      }
      const electorate = data.electorates[playerMove.electorate];
      const chosenPlayer = playerMove.chosenPlayer;
      const eligibleNobles = getTieBreakEligibleNobles(electorate, chosenPlayer);
      if (eligibleNobles.length > 1) {
        data.pendingDecision = {
          type: 'tie_break',
          activePlayers: [chosenPlayer],
          data: {
            ...data.pendingDecision.data,
            stage: 'choose_noble',
            chosenPlayer,
            eligibleNobles: eligibleNobles.map(({ spaceIndex, noble }) => ({
              spaceIndex,
              side: noble.side,
              age: noble.age
            }))
          }
        };
        break;
      }

      resolveTieBreakElector(data, electorate, chosenPlayer, eligibleNobles[0]?.spaceIndex);
      data.pendingDecision = null;
      (electorate as any).resolvedInPhase5 = true;
      break;
    }

    case 'tie_break_select_noble': {
      const decision = data.pendingDecision;
      if (decision.type !== 'tie_break' || decision.data?.stage !== 'choose_noble') {
        throw new Error('No aristocrat selection is pending for this tie-break.');
      }
      const chosenPlayer = Number(decision.data.chosenPlayer);
      if (player !== chosenPlayer) {
        throw new Error('Only the chosen player can select their aristocrat.');
      }
      if (playerMove.electorate !== decision.data.electorate) {
        throw new Error('Invalid electorate for this tie-break.');
      }
      const electorate = data.electorates[playerMove.electorate];
      const eligibleSpaceIndexes = (decision.data.eligibleNobles as { spaceIndex: number }[]).map(n => n.spaceIndex);
      if (!eligibleSpaceIndexes.includes(playerMove.spaceIndex)) {
        throw new Error('That aristocrat is not eligible to become Elector.');
      }

      resolveTieBreakElector(data, electorate, chosenPlayer, playerMove.spaceIndex);
      data.pendingDecision = null;
      (electorate as any).resolvedInPhase5 = true;
      break;
    }

    default:
      throw new Error(`Unexpected move type in Phase V: ${playerMove.type}`);
  }
}

function getTieBreakEligibleNobles(
  electorate: GameData['electorates'][ElectorateId],
  player: number
): { spaceIndex: number; noble: NonNullable<typeof electorate.elector> }[] {
  const eligible = electorate.aristocratSpaces.flatMap((piece, spaceIndex) => {
    if (!piece || !('side' in piece) || piece.player !== player) return [];
    if (electorate.category === 'spiritual' && piece.side !== 'baron') return [];
    return [{ spaceIndex, noble: piece }];
  });
  if (electorate.grayEminence?.player === player) eligible.push({ spaceIndex: -1, noble: electorate.grayEminence });
  return eligible;
}

function resolveTieBreakElector(
  data: GameData,
  electorate: GameData['electorates'][ElectorateId],
  chosenPlayer: number,
  chosenIndex?: number
): void {
  const tieData = data.pendingDecision?.data;
  const tiedPlayers = (tieData?.tiedPlayers as number[] | undefined) ?? [];
  const tiedScore = tieData?.tiedScore as number | undefined;
  const emperorName = data.players[data.emperorPlayer].name;
  const chosenName = data.players[chosenPlayer].name;
  const tiePrefix = `${electorate.name}: ${joinNames(tiedPlayers.map(p => data.players[p].name))} tied${tiedScore !== undefined ? ` at ${tiedScore} PP` : ''}. `
    + `Emperor ${emperorName} chose ${chosenPlayer === data.emperorPlayer ? 'themselves' : chosenName}`;

  // Choosing the incumbent in a tie keeps the existing elector in place.
  // In spiritual electorates this also avoids demoting a Baron whose color
  // still holds the seat.
  if (electorate.elector?.player === chosenPlayer
    && (electorate.category !== 'spiritual' || electorate.elector.side === 'baron')) {
    data.log.push({
      round: data.round,
      phase: 'phase_5_new_electors',
      player: chosenPlayer,
      message: `${tiePrefix}, so ${chosenName} keeps the Elector seat.`,
      timestamp: logTime()
    });
    return;
  }

  const chosenNoble = chosenIndex === undefined ? null : chosenIndex === -1 ? electorate.grayEminence : electorate.aristocratSpaces[chosenIndex];

  // Seat the new Elector first, so the displaced one can take the space it frees.
  const oldElector = electorate.elector;
  electorate.elector = null;
  let displacedNote: string | null = null;

  if (chosenNoble && 'side' in chosenNoble && chosenNoble.player === chosenPlayer) {
    const chosenAristocrat = chosenNoble as Aristocrat;
    if (chosenIndex === -1) electorate.grayEminence = null;
    else electorate.aristocratSpaces[chosenIndex!] = null;
    electorate.elector = chosenAristocrat;
    if (oldElector) displacedNote = relocateDisplacedElector(data, electorate, oldElector);
    data.players[chosenPlayer].victoryPoints += 2;
    data.log.push({
      round: data.round,
      phase: 'phase_5_new_electors',
      player: chosenPlayer,
      message: `${tiePrefix}: ${chosenPlayer === data.emperorPlayer ? 'their' : `${chosenName}'s`} ${describeNoble(chosenAristocrat)} becomes Elector (+2 VP).`,
      timestamp: logTime()
    });
    logDisplacedElector(data, displacedNote);
    if (electorate.id === 'mainz') {
      data.players[chosenPlayer].victoryPoints += 1;
      data.log.push({
        round: data.round,
        phase: 'phase_5_new_electors',
        player: chosenPlayer,
        message: `${data.players[chosenPlayer].name} gains 1 VP for holding the Mainz Elector seat.`,
        timestamp: logTime()
      });
    }
  } else {
    if (oldElector) displacedNote = relocateDisplacedElector(data, electorate, oldElector);
    data.log.push({
      round: data.round,
      phase: 'phase_5_new_electors',
      player: chosenPlayer,
      message: `${tiePrefix}, but ${noEligibleElectorReason(electorate, chosenPlayer, data)}. ${displacedNote ? 'The Elector seat is left empty.' : 'The Elector seat stays empty.'}`,
      timestamp: logTime()
    });
    logDisplacedElector(data, displacedNote);
  }
}

/**
 * Get the list of players who hold elector positions.
 */
function getElectorPlayers(data: GameData): number[] {
  const players = new Set<number>();
  for (const electorate of Object.values(data.electorates)) {
    if (electorate.isClosed) continue;
    if (electorate.elector) {
      players.add(electorate.elector.player);
    }
  }
  return Array.from(players);
}

// Re-export types for convenience
export type { GameData, Move, GamePhase } from './types.js';
