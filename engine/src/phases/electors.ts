/**
 * Phase V: New Electors resolution logic
 *
 * For each electorate, tally power points of all players present.
 * The player with the most power points becomes the new Elector.
 * Ties are broken by the Emperor.
 * A new Elector earns 2 VP. An existing Elector who retains the seat earns 0 VP.
 */

import type { Aristocrat, ElectorateState, GameData, Knight, ElectorateId } from '../types.js';
import { describeNoble, knightOwner, noEligibleElectorReason, logTime } from '../log.js';
import { canEnterSpace, pushOutKnight } from '../pushing.js';

export interface PowerTally {
  player: number;
  points: number;
  details: {
    knights: number;
    cities: number;
    barons: number;
    couples: number;
    empireCities: number;
  };
}

/**
 * Count all power points in an electorate for each player.
 */
export function tallyPowerPoints(
  electorate: ElectorateState,
  emperorPlayer: number,
  totalPlayers: number
): PowerTally[] {
  const tallies: Record<number, PowerTally> = {};
  for (let p = 0; p < totalPlayers; p++) {
    tallies[p] = {
      player: p,
      points: 0,
      details: { knights: 0, cities: 0, barons: 0, couples: 0, empireCities: 0 }
    };
  }

  // Knights in Castle spaces (1 PP each)
  for (const knight of electorate.castleSpaces) {
    if (knight && tallies[knight.player]) {
      tallies[knight.player].points += 1;
      tallies[knight.player].details.knights += 1;
    }
  }

  // Aristocrat spaces: Knights (1 PP) and Aristocrats (Baron=1 PP, Couple=2 PP)
  for (const piece of electorate.aristocratSpaces) {
    if (!piece) continue;
    if ('side' in piece) {
      const aristocrat = piece as Aristocrat;
      const pts = aristocrat.side === 'couple' ? 2 : 1;
      if (tallies[aristocrat.player]) {
        tallies[aristocrat.player].points += pts;
        if (aristocrat.side === 'couple') tallies[aristocrat.player].details.couples += 1;
        else tallies[aristocrat.player].details.barons += 1;
      }
    } else {
      const knight = piece as Knight;
      if (tallies[knight.player]) {
        tallies[knight.player].points += 1;
        tallies[knight.player].details.knights += 1;
      }
    }
  }

  // Cities (1 PP each). Empire cities count for the Emperor.
  for (const city of electorate.citySpaces) {
    if (!city) continue;
    if (city.player === 'empire') {
      if (tallies[emperorPlayer]) {
        tallies[emperorPlayer].points += 1;
        tallies[emperorPlayer].details.empireCities += 1;
      }
    } else {
      const owner = city.player as number;
      if (tallies[owner]) {
        tallies[owner].points += 1;
        tallies[owner].details.cities += 1;
      }
    }
  }

  // The current elector also contributes their own power (Baron=1, Couple=2)
  if (electorate.elector) {
    const elector = electorate.elector;
    const pts = elector.side === 'couple' ? 2 : 1;
    if (tallies[elector.player]) {
      tallies[elector.player].points += pts;
      if (elector.side === 'couple') tallies[elector.player].details.couples += 1;
      else tallies[elector.player].details.barons += 1;
    }
  }

  // Gray Eminence is a separate Baron space beside the privilege space.
  if (electorate.grayEminence && tallies[electorate.grayEminence.player]) {
    tallies[electorate.grayEminence.player].points += 1;
    tallies[electorate.grayEminence.player].details.barons += 1;
  }

  return Object.values(tallies)
    .filter(t => t.points > 0)
    .sort((a, b) => b.points - a.points);
}

/**
 * Execute Phase V for all electorates.
 * Sets pendingDecision if a tie-break is needed.
 */
export function executeNewElectorsPhase(data: GameData): void {
  const grayOwner = data.players.find(player => !player.dropped && player.actionCardsUsedThisRound.includes('gray_eminence'));
  if (grayOwner) {
    if (grayOwner.baronsInSupply <= 0) {
      data.log.push({
        round: data.round,
        phase: 'phase_5_new_electors',
        player: grayOwner.id,
        message: `${grayOwner.name} could not use the Gray Eminence card: no Barons left in supply.`,
        timestamp: logTime()
      });
      grayOwner.actionCardsUsedThisRound = grayOwner.actionCardsUsedThisRound.filter(id => id !== 'gray_eminence');
    } else {
      const eligible = Object.values(data.electorates).filter(e => !e.isClosed && !e.grayEminence);
      if (eligible.length > 0) {
        data.pendingDecision = {
          type: 'gray_eminence_choice',
          activePlayers: [grayOwner.id]
        };
        return;
      }
      grayOwner.actionCardsUsedThisRound = grayOwner.actionCardsUsedThisRound.filter(id => id !== 'gray_eminence');
    }
  }

  const electorateIds: ElectorateId[] = [
    'trier', 'koln', 'mainz', 'rhein', 'saxony', 'brandenburg', 'bohemia'
  ];

  for (const eId of electorateIds) {
    const electorate = data.electorates[eId];
    if (electorate.isClosed || (electorate as any).resolvedInPhase5) continue;

    const tallies = tallyPowerPoints(electorate, data.emperorPlayer, data.players.length);

    if (tallies.length === 0) {
      // No one has presence — electorate has no elector
      if (electorate.elector) {
        data.log.push({
          round: data.round,
          phase: 'phase_5_new_electors',
          message: `${electorate.name}: no one has any power there, so the Elector seat is vacated.`,
          timestamp: logTime()
        });
        electorate.elector = null;
      }
      electorate.privilegeUsed = false;
      (electorate as any).resolvedInPhase5 = true;
      continue;
    }

    const topScore = tallies[0].points;
    const topPlayers = tallies.filter(t => t.points === topScore);

    if (topPlayers.length === 1) {
      const winner = topPlayers[0].player;
      const previousElector = electorate.elector?.player;
      const currentElectorIsEligible = electorate.elector !== null &&
        (electorate.category !== 'spiritual' || electorate.elector.side === 'baron');

      // A spiritual electorate can only be held by a Baron. A player must
      // have an eligible aristocrat in the electorate to claim a vacated seat.
      if (previousElector !== winner || !currentElectorIsEligible) {
        const eligibleChoices = getEligibleElectorChoices(electorate, winner);
        if (eligibleChoices.length > 1) {
          data.pendingDecision = {
            type: 'elector_choice',
            activePlayers: [winner],
            data: { electorate: eId, eligibleNobles: eligibleChoices, points: topScore }
          };
          return;
        }
        const change = selectNewElector(data, electorate, winner, eligibleChoices[0]);
        if (change.seated) {
          data.players[winner].victoryPoints += 2;
          data.log.push({
            round: data.round,
            phase: 'phase_5_new_electors',
            player: winner,
            message: `${electorate.name}: ${data.players[winner].name} has the most power (${topScore} PP); their ${describeNoble(electorate.elector!)} becomes Elector (+2 VP).`,
            timestamp: logTime()
          });
        } else {
          data.log.push({
            round: data.round,
            phase: 'phase_5_new_electors',
            player: winner,
            message: `${electorate.name}: ${data.players[winner].name} has the most power (${topScore} PP) but cannot take the seat: ${noEligibleElectorReason(electorate, winner, data)}. ${change.displacedNote ? 'The Elector seat is left empty.' : 'The Elector seat stays empty.'}`,
            timestamp: logTime()
          });
        }
        logDisplacedElector(data, change.displacedNote);
      } else {
        data.log.push({
          round: data.round,
          phase: 'phase_5_new_electors',
          player: winner,
          message: `${electorate.name}: ${data.players[winner].name} keeps the Elector seat (${topScore} PP).`,
          timestamp: logTime()
        });
      }

      // Mainz awards 1 VP to the player who holds its elector seat after
      // Phase V resolution, whether they retained or newly claimed it.
      if (eId === 'mainz' && electorate.elector) {
        const electorOwner = electorate.elector.player;
        data.players[electorOwner].victoryPoints += 1;
        data.log.push({
          round: data.round,
          phase: 'phase_5_new_electors',
          player: electorOwner,
        message: `${data.players[electorOwner].name} gains 1 VP for holding the Mainz Elector seat.`,
          timestamp: logTime()
        });
      }
      (electorate as any).resolvedInPhase5 = true;
    } else {
      // Tie — Emperor breaks it
      data.pendingDecision = {
        type: 'tie_break',
        activePlayers: [data.emperorPlayer],
        data: {
          electorate: eId,
          tiedPlayers: topPlayers.map(t => t.player),
          tiedScore: topScore
        }
      };
      return; // Stop processing — wait for Emperor's decision
    }

    electorate.privilegeUsed = false;
  }

  // All electorates in Phase V have been resolved! Clean up flags.
  for (const e of Object.values(data.electorates)) {
    delete (e as any).resolvedInPhase5;
  }
}

/**
 * Move an aristocrat from the electorate's aristocrat spaces to the elector slot.
 * Moves the old elector (if any) back to an aristocrat space.
 */
export function getEligibleElectorChoices(electorate: ElectorateState, player: number): number[] {
  const eligible: number[] = [];
  for (let i = 0; i < electorate.aristocratSpaces.length; i++) {
    const piece = electorate.aristocratSpaces[i];
    if (piece && 'side' in piece && piece.player === player
      && (electorate.category !== 'spiritual' || piece.side === 'baron')) {
      eligible.push(i);
    }
  }
  if (electorate.grayEminence?.player === player
    && (electorate.category !== 'spiritual' || electorate.grayEminence.side === 'baron')) {
    eligible.push(-1);
  }
  return eligible;
}

export function selectNewElector(data: GameData, electorate: ElectorateState, player: number, chosenIndex?: number): ElectorChange {
  // Find the player's aristocrat with highest power in this electorate
  // Prefer Barons in spiritual, either in secular
  let bestIndex = -1;
  let bestNoble: Aristocrat | null = null;

  for (let i = 0; i < electorate.aristocratSpaces.length; i++) {
    const piece = electorate.aristocratSpaces[i];
    if (!piece || !('side' in piece)) continue;
    const noble = piece as Aristocrat;
    if (noble.player !== player) continue;

    // In spiritual electorates, only Barons can be electors
    if (electorate.category === 'spiritual' && noble.side !== 'baron') continue;

    if (chosenIndex !== undefined) {
      if (chosenIndex === i) {
        bestNoble = noble;
        bestIndex = i;
        break;
      }
    } else if (!bestNoble) {
      bestNoble = noble;
      bestIndex = i;
    } else {
      // Prefer younger aristocrats (they'll live longer)
      if (noble.age < bestNoble.age) {
        bestNoble = noble;
        bestIndex = i;
      }
    }
  }

  const grayNoble = electorate.grayEminence;
  if (chosenIndex === -1 && grayNoble?.player === player &&
      (electorate.category !== 'spiritual' || grayNoble.side === 'baron')) {
    bestNoble = grayNoble;
    bestIndex = -2;
  } else if (chosenIndex === undefined && grayNoble?.player === player &&
      (electorate.category !== 'spiritual' || grayNoble.side === 'baron') &&
      (!bestNoble || grayNoble.age < bestNoble.age)) {
    bestNoble = grayNoble;
    bestIndex = -2;
  }

  const oldElector = electorate.elector;
  electorate.elector = null;

  // Seat the new Elector first: that frees the space they came from, which the
  // displaced Elector can then move to.
  if (bestIndex !== -1 && bestNoble) {
    if (bestIndex === -2) electorate.grayEminence = null;
    else electorate.aristocratSpaces[bestIndex] = null;
    electorate.elector = bestNoble;
  }
  const displacedNote = oldElector ? relocateDisplacedElector(data, electorate, oldElector) : null;
  return { seated: electorate.elector !== null, displacedNote };
}

/** Logs where a displaced Elector went (no-op when no Elector was displaced). */
export function logDisplacedElector(data: GameData, note: string | null): void {
  if (!note) return;
  data.log.push({ round: data.round, phase: 'phase_5_new_electors', message: note, timestamp: logTime() });
}

/** Result of selectNewElector: whether the player took the seat, and the log line for the Elector it displaced. */
export interface ElectorChange {
  seated: boolean;
  displacedNote: string | null;
}

/**
 * Puts an Elector who lost their seat back on the board, as the rules require:
 * on an empty aristocrat space in the same electorate; if there is none, they must
 * push away a knight from an aristocrat space (an opponent's before their owner's
 * own); if that is not possible either, the piece returns to its owner's supply.
 * Returns the log line describing where they went.
 */
export function relocateDisplacedElector(data: GameData, electorate: ElectorateState, oldElector: Aristocrat): string {
  const owner = data.players[oldElector.player];
  const ownerName = owner?.name ?? 'Unknown';
  const who = `${ownerName}'s former Elector, a ${describeNoble(oldElector)},`;

  const emptySlot = electorate.aristocratSpaces.findIndex(space => space === null);
  if (emptySlot !== -1) {
    electorate.aristocratSpaces[emptySlot] = oldElector;
    return `${who} moves to an aristocrat space in ${electorate.name}.`;
  }

  const knightSlots = electorate.aristocratSpaces
    .map((piece, index) => ({ piece, index }))
    .filter((slot): slot is { piece: Knight; index: number } =>
      slot.piece !== null && !('side' in slot.piece) && canEnterSpace(data, electorate, slot.index, oldElector)
    );
  const knightSlot = knightSlots.find(slot => slot.piece.player !== oldElector.player) ?? knightSlots[0];
  if (knightSlot) {
    const knight = knightSlot.piece;
    pushOutKnight(data, electorate, knightSlot.index);
    electorate.aristocratSpaces[knightSlot.index] = oldElector;
    return `${who} moves to an aristocrat space in ${electorate.name}, pushing ${knightOwner(data, knight.player, oldElector.player)} knight back to supply.`;
  }

  if (owner) owner.baronsInSupply++;
  const hasKnight = electorate.aristocratSpaces.some(piece => piece !== null && !('side' in piece));
  return `${who} returns to ${ownerName}'s supply: ${hasKnight
    ? `no knight in ${electorate.name} can be pushed`
    : `every aristocrat space in ${electorate.name} is taken by aristocrats`}.`;
}

export function placeGrayEminence(data: GameData, electorateId: ElectorateId, player: number): void {
  const electorate = data.electorates[electorateId];
  if (!electorate || electorate.isClosed || electorate.grayEminence) throw new Error('Choose an open electorate without a Gray Eminence Baron.');
  if (!data.players[player].actionCardsUsedThisRound.includes('gray_eminence')) throw new Error('You have no Gray Eminence card to use.');
  if (data.players[player].baronsInSupply <= 0) throw new Error('No Barons remain in your supply.');
  data.players[player].baronsInSupply--;
  data.players[player].actionCardsUsedThisRound = data.players[player].actionCardsUsedThisRound.filter(id => id !== 'gray_eminence');
  electorate.grayEminence = { id: `gray-eminence-${player}-${data.round}`, player, side: 'baron', age: 45 };
  data.log.push({ round: data.round, phase: 'phase_5_new_electors', player, message: `${data.players[player].name} used the Gray Eminence card to place a Baron in ${electorate.name} (+1 PP).`, timestamp: logTime() });
}
