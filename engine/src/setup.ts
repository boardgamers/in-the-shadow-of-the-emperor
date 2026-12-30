/**
 * Initialization and Setup logic for In the Shadow of the Emperor
 */

import { ACTION_CARDS, ELECTORATES, PLAYER_COLORS } from './constants.js';
import {
  ActionCardId,
  ElectorateId,
  ElectorateState,
  GameData,
  PlayerState
} from './types.js';
import { createFeats } from './achievements.js';
import { logTime } from './log.js';

export function initializeGame(
  playerCount: number,
  options: Record<string, unknown> = {},
  seed: string = 'default-seed'
): GameData {
  if (playerCount < 2 || playerCount > 4) {
    throw new Error(`Invalid player count: ${playerCount}. In the Shadow of the Emperor supports 2-4 players.`);
  }

  // 1. Initialize Players
  // Shuffle colors from the game seed so the seat-to-color mapping (and thus
  // the clockwise turn order) is not always red, blue, yellow, green.
  let colorSeed = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    colorSeed ^= seed.charCodeAt(i);
    colorSeed = Math.imul(colorSeed, 16777619);
  }
  let randomState = colorSeed >>> 0;
  const nextRandom = (): number => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState / 0x100000000;
  };
  const shuffledColors = [...PLAYER_COLORS];
  for (let i = shuffledColors.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom() * (i + 1));
    [shuffledColors[i], shuffledColors[j]] = [shuffledColors[j], shuffledColors[i]];
  }

  const players: PlayerState[] = [];
  const playerNames = {
    red: 'Ruby',
    blue: 'Sapphire',
    yellow: 'Gold',
    green: 'Emerald'
  } as const;
  for (let i = 0; i < playerCount; i++) {
    players.push({
      id: i,
      color: shuffledColors[i],
      name: playerNames[shuffledColors[i]],
      thalers: 7, // Starting thalers on space 7
      victoryPoints: 0,
      knightsInSupply: 3, // 3 total knights per player
      baronsInSupply: 7,  // 7 total aristocrat tiles per player
      citiesInSupply: 3,  // 3 cities available
      actionCardsInPlay: [],
      actionCardsUsedThisRound: [],
      hasPassedActionPhase: false,
      vote: null
    });
  }

  // 2. Initialize Electorates
  const electorates: Record<ElectorateId, ElectorateState> = {} as Record<ElectorateId, ElectorateState>;
  for (const [id, def] of Object.entries(ELECTORATES)) {
    const eId = id as ElectorateId;
    electorates[eId] = {
      id: eId,
      name: def.name,
      category: def.category,
      isClosed: false,
      elector: null,
      privilegeUsed: false,
      grayEminence: null,
      aristocratSpaces: new Array(def.aristocratSpacesCount).fill(null),
      citySpaces: new Array(def.citySpacesCount).fill(null),
      castleSpaces: new Array(def.castleSpacesCount).fill(null)
    };
  }

  // 2-player rule: 1 spiritual and 1 secular electorate are closed
  if (playerCount === 2) {
    const spiritualIds: ElectorateId[] = ['trier', 'koln', 'mainz'];
    const secularIds: ElectorateId[] = ['rhein', 'saxony', 'brandenburg', 'bohemia'];

    const spiritualOverride = options.closedSpiritual as ElectorateId;
    const secularOverride = options.closedSecular as ElectorateId;
    const spiritualCandidates = spiritualIds.includes(spiritualOverride) ? [spiritualOverride] : spiritualIds;
    const secularCandidates = secularIds.includes(secularOverride) ? [secularOverride] : secularIds;
    const closedSpiritual = spiritualCandidates[Math.floor(nextRandom() * spiritualCandidates.length)];
    const closedSecular = secularCandidates[Math.floor(nextRandom() * secularCandidates.length)];

    if (electorates[closedSpiritual]) electorates[closedSpiritual].isClosed = true;
    if (electorates[closedSecular]) electorates[closedSecular].isClosed = true;
  }

  // 3. Card supply based on player count
  const cardSupply: Record<ActionCardId, number> = {} as Record<ActionCardId, number>;
  for (const [cardId, def] of Object.entries(ACTION_CARDS)) {
    const cId = cardId as ActionCardId;
    if (playerCount === 4) {
      cardSupply[cId] = def.counts.fourPlayers;
    } else if (playerCount === 3) {
      cardSupply[cId] = def.counts.threePlayers;
    } else {
      cardSupply[cId] = def.counts.twoPlayers;
    }
  }

  // Pick a reproducible starting player from the game seed. The engine keeps
  // player IDs tied to platform seats, so turn order starts at this seat and
  // proceeds clockwise through the existing IDs.
  let seedHash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    seedHash ^= seed.charCodeAt(i);
    seedHash = Math.imul(seedHash, 16777619);
  }
  const startingPlayer = (seedHash >>> 0) % playerCount;

  // The randomly selected starting player is also the Emperor.
  const emperorPlayer = startingPlayer;

  const gameData: GameData = {
    round: 1,
    phase: 'setup',
    players,
    electorates,
    emperorPlayer,
    emperorNoble: null,
    rivalPlayer: null,
    excommunicatedElectorate: null,
    churchInfluenceElectorate: null,
    empireCitiesInSupply: 3,
    cardSupply,
    activePlayerIndex: startingPlayer,
    pendingDecision: null,
    log: [
      {
        round: 1,
        phase: 'setup',
        message: `Game started with ${playerCount} players. ${players[startingPlayer].name} is the first Emperor.`,
        timestamp: logTime()
      }
    ],
    feats: createFeats(playerCount, startingPlayer),
    options,
    seed
  };

  return gameData;
}
