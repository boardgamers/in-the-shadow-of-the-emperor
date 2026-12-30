/**
 * Phase III: Descendants logic
 */

import { featsOf } from '../achievements.js';
import { childrenPerBirth, type ChildGender } from '../births.js';
import { ACTION_CARDS } from '../constants.js';
import type { Aristocrat, ElectorateId, GameData, Move } from '../types.js';
import { knightOwner, logTime, nextPieceId } from '../log.js';
import { assertCanEnterSpace, canEnterSpace, pushOutKnight } from '../pushing.js';
import { canBeDeclined, canOfferMarriage } from '../marriage.js';
import { gainThalers } from '../thalers.js';

export function executeDescendantsPhase(data: GameData): boolean {
  if (data.pendingDecision) {
    return true; // Already waiting for player input
  }

  const numPlayers = data.players.length;

  // We loop starting from activePlayerIndex up to numPlayers
  // We use a marker in pendingDecision or track progress
  // If activePlayerIndex has processed all players, transition to Phase IV
  while (true) {
    const player = data.players[data.activePlayerIndex];
    if (!player || player.dropped) {
      if (advanceToNextDescendantPlayer(data)) {
        return false; // All players done
      }
      continue;
    }
    const cards = player.actionCardsInPlay;

    if (cards.length === 0) {
      data.log.push({
        round: data.round,
        phase: 'phase_3_descendants',
        player: player.id,
        message: `${player.name} has no descendants (no action cards from last round).`,
        timestamp: logTime()
      });
      if (advanceToNextDescendantPlayer(data)) {
        return false; // All players done
      }
      continue;
    }

    let blueCount = 0;
    let pinkCount = 0;
    for (const cardId of cards) {
      const def = ACTION_CARDS[cardId];
      if (def.color === 'blue') blueCount++;
      else if (def.color === 'pink') pinkCount++;
    }

    if (blueCount === 0 && pinkCount === 0) {
      data.log.push({
        round: data.round,
        phase: 'phase_3_descendants',
        player: player.id,
        message: `${player.name} has no descendants (only neutral cards).`,
        timestamp: logTime()
      });
      if (advanceToNextDescendantPlayer(data)) {
        return false;
      }
      continue;
    }

    if (blueCount > pinkCount) {
      // Son
      if (player.baronsInSupply <= 0) {
        data.log.push({
          round: data.round,
          phase: 'phase_3_descendants',
          player: player.id,
          message: `${player.name} had a Son, but has no Barons left in supply.`,
          timestamp: logTime()
        });
        if (advanceToNextDescendantPlayer(data)) {
          return false;
        }
        continue;
      }

      // Check if there is any legal space (empty aristocrat space, or space with a pushable knight)
      const hasLegalSpace = Object.values(data.electorates).some(electorate => {
        if (electorate.isClosed) return false;
        return electorate.aristocratSpaces.some((_, spaceIndex) =>
          canEnterSpace(data, electorate, spaceIndex, { player: player.id, side: 'baron' })
        );
      });

      if (!hasLegalSpace) {
        data.log.push({
          round: data.round,
          phase: 'phase_3_descendants',
          player: player.id,
          message: `${player.name} had a Son, but there is no free aristocrat space on the board.`,
          timestamp: logTime()
        });
        if (advanceToNextDescendantPlayer(data)) {
          return false;
        }
        continue;
      }

      data.pendingDecision = {
        type: 'place_son',
        activePlayers: [player.id]
      };
      return true; // Wait for player move
    } else {
      // Daughter
      // Find if any opponent has an eligible unmarried Baron
      const eligibleBarons = findEligibleBaronsForMarriage(data, player.id);

      if (eligibleBarons.length === 0) {
        // Automatically goes to convent
        gainThalers(player, 1);
        data.log.push({
          round: data.round,
          phase: 'phase_3_descendants',
          player: player.id,
          message: `${player.name} had a Daughter; with no ${data.declinedBarons ? 'other ' : ''}unmarried Baron to marry, she enters a convent (+1 thaler).`,
          timestamp: logTime()
        });
        if (finishChild(data, 'daughter')) {
          return false;
        }
        continue;
      }

      // Can propose marriage or send to convent
      data.pendingDecision = {
        type: 'marriage_offer',
        activePlayers: [player.id],
        data: { step: 'propose_or_convent' }
      };
      return true;
    }
  }
}

export function handleDescendantMove(data: GameData, move: Move, player: number): void {
  if (!data.pendingDecision) {
    throw new Error('No pending decision in Descendants phase.');
  }

  switch (move.type) {
    case 'place_son': {
      if (data.pendingDecision.type !== 'place_son') {
        throw new Error('Expected place_son move.');
      }
      const electorate = data.electorates[move.electorate];
      if (!electorate || electorate.isClosed) {
        throw new Error('Invalid or closed electorate.');
      }
      if (move.spaceIndex < 0 || move.spaceIndex >= electorate.aristocratSpaces.length) {
        throw new Error('Invalid space index.');
      }

      assertCanEnterSpace(data, electorate, move.spaceIndex, { player, side: 'baron' });
      const pushedKnightOwner = pushOutKnight(data, electorate, move.spaceIndex)?.player;

      const pState = data.players[player];
      pState.baronsInSupply--;
      const newSon: Aristocrat = {
        id: nextPieceId(data, `noble-${player}`),
        player: player,
        side: 'baron',
        age: 15
      };
      electorate.aristocratSpaces[move.spaceIndex] = newSon;

      data.log.push({
        round: data.round,
        phase: 'phase_3_descendants',
        player,
        message: `${data.players[player].name} had a Son and placed him as a 15-year-old Baron in ${electorate.name}${pushedKnightOwner !== undefined ? `, pushing ${knightOwner(data, pushedKnightOwner, player)} knight back to supply` : ''}.`,
        timestamp: logTime()
      });

      data.pendingDecision = null;
      finishChild(data, 'son');
      break;
    }

    case 'send_to_convent': {
      if (data.pendingDecision.type !== 'marriage_offer') {
        throw new Error('Expected marriage_offer decision.');
      }
      const pState = data.players[player];
      gainThalers(pState, 1);

      data.log.push({
        round: data.round,
        phase: 'phase_3_descendants',
        player,
        message: `${data.players[player].name} had a Daughter and sent her to a convent (+1 thaler).`,
        timestamp: logTime()
      });

      data.pendingDecision = null;
      finishChild(data, 'daughter');
      break;
    }

    case 'propose_marriage': {
      if (data.pendingDecision.type !== 'marriage_offer') {
        throw new Error('Expected marriage_offer decision.');
      }
      if (move.targetPlayer === player) {
        throw new Error('Cannot propose marriage to your own Baron.');
      }

      const electorate = data.electorates[move.electorate];
      if (!electorate || electorate.isClosed) {
        throw new Error('Invalid or closed electorate.');
      }
      const targetPiece = electorate.aristocratSpaces[move.spaceIndex];
      if (!targetPiece || !('side' in targetPiece) || targetPiece.side !== 'baron' || targetPiece.player !== move.targetPlayer) {
        throw new Error('Target space must contain an opponent Baron.');
      }
      if (!canOfferMarriage(data, player, targetPiece)) {
        throw new Error('This Baron already declined a Daughter from this birth.');
      }

      if (!canBeDeclined(data.players[player])) {
        const age = targetPiece.age;
        marryDaughter(data, player, targetPiece);
        data.log.push({
          round: data.round,
          phase: 'phase_3_descendants',
          player,
          message: `${data.players[player].name} had a Daughter and married her to ${data.players[move.targetPlayer].name}'s ${age}-year-old Baron in ${electorate.name}, who could not decline: he became a Couple, and ${data.players[player].name} gains 1 VP.`,
          timestamp: logTime()
        });
        data.pendingDecision = null;
        finishChild(data, 'daughter');
        break;
      }

      data.pendingDecision = {
        type: 'marriage_offer',
        activePlayers: [move.targetPlayer],
        data: {
          step: 'respond',
          proposingPlayer: player,
          targetPlayer: move.targetPlayer,
          electorate: move.electorate,
          spaceIndex: move.spaceIndex
        }
      };

      data.log.push({
        round: data.round,
        phase: 'phase_3_descendants',
        player,
        message: `${data.players[player].name} had a Daughter and offered her in marriage to ${data.players[move.targetPlayer].name}'s ${targetPiece.age}-year-old Baron in ${electorate.name}.`,
        timestamp: logTime()
      });
      break;
    }

    case 'respond_marriage': {
      if (data.pendingDecision.type !== 'marriage_offer' || data.pendingDecision.data?.step !== 'respond') {
        throw new Error('Not waiting for marriage response.');
      }
      const d = data.pendingDecision.data;
      const proposingPlayer = d.proposingPlayer as number;
      const targetPlayer = d.targetPlayer as number;
      const electorateId = d.electorate as ElectorateId;
      const spaceIndex = d.spaceIndex as number;

      const electorate = data.electorates[electorateId];
      const targetPiece = electorate.aristocratSpaces[spaceIndex] as Aristocrat;

      if (move.accept) {
        marryDaughter(data, proposingPlayer, targetPiece);

        data.log.push({
          round: data.round,
          phase: 'phase_3_descendants',
          player: targetPlayer,
          message: `${data.players[targetPlayer].name} accepted: their Baron in ${electorate.name} became a Couple, and ${data.players[proposingPlayer].name} gains 1 VP.`,
          timestamp: logTime()
        });
      } else {
        // Declined -> Daughter goes to convent
        gainThalers(data.players[proposingPlayer], 1);
        (data.declinedBarons ??= []).push(targetPiece.id);

        data.log.push({
          round: data.round,
          phase: 'phase_3_descendants',
          player: targetPlayer,
          message: `${data.players[targetPlayer].name} declined; ${data.players[proposingPlayer].name}'s Daughter enters a convent (+1 thaler for ${data.players[proposingPlayer].name}).`,
          timestamp: logTime()
        });
      }

      data.pendingDecision = null;
      finishChild(data, 'daughter');
      break;
    }

    default:
      throw new Error(`Unexpected move in Descendants phase: ${move.type}`);
  }
}

/** The Baron becomes a Couple, and the Daughter's player gains 1 VP. */
function marryDaughter(data: GameData, proposingPlayer: number, baron: Aristocrat): void {
  baron.side = 'couple';
  data.players[proposingPlayer].victoryPoints += 1;
  const feats = featsOf(data, proposingPlayer);
  if (feats && !feats.marriedInto.includes(baron.player)) feats.marriedInto.push(baron.player);
}

function findEligibleBaronsForMarriage(data: GameData, proposingPlayer: number): { electorate: ElectorateId; spaceIndex: number }[] {
  const result: { electorate: ElectorateId; spaceIndex: number }[] = [];
  for (const electorate of Object.values(data.electorates)) {
    if (electorate.isClosed) continue;
    for (let i = 0; i < electorate.aristocratSpaces.length; i++) {
      const piece = electorate.aristocratSpaces[i];
      if (canOfferMarriage(data, proposingPlayer, piece)) {
        result.push({ electorate: electorate.id, spaceIndex: i });
      }
    }
  }
  return result;
}

/**
 * Call when one child of the active player is resolved. Stays on that player while
 * they have more children, otherwise moves on. Returns true when Phase III is complete.
 */
export function finishChild(data: GameData, gender: ChildGender): boolean {
  const resolved = (data.childrenResolved ?? 0) + 1;
  if (resolved < childrenPerBirth(data.players[data.activePlayerIndex], gender)) {
    data.childrenResolved = resolved;
    return false;
  }
  return advanceToNextDescendantPlayer(data);
}

/** Ends the active player's descendants, skipping any children they have left. */
export function advanceToNextDescendantPlayer(data: GameData): boolean {
  delete data.childrenResolved;
  delete data.declinedBarons;
  const numPlayers = data.players.length;
  const endSeat = data.descendantsEndSeat ?? data.emperorPlayer;
  let nextIndex = (data.activePlayerIndex + 1) % numPlayers;
  let checked = 0;

  while (checked < numPlayers) {
    // If we have wrapped around back to the seat that started, Phase III is complete
    if (nextIndex === endSeat) {
      // Phase III complete! Return action cards to supply
      for (const p of data.players) {
        p.actionCardsInPlay = [];
      }

      delete data.descendantsEndSeat;
      data.phase = 'phase_4_actions';
      data.activePlayerIndex = data.emperorPlayer;
      return true; // Finished
    }

    if (!data.players[nextIndex]?.dropped) {
      data.activePlayerIndex = nextIndex;
      return false; // Still more players
    }

    nextIndex = (nextIndex + 1) % numPlayers;
    checked++;
  }

  for (const p of data.players) {
    p.actionCardsInPlay = [];
  }
  delete data.descendantsEndSeat;
  data.phase = 'phase_4_actions';
  data.activePlayerIndex = data.emperorPlayer;
  return true;
}
