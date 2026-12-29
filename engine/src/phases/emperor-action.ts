/**
 * Phase VII: Emperor Action logic
 */

import { ROUND_TRACK_REWARDS } from '../constants.js';
import type { ElectorateId, GameData, Move } from '../types.js';
import { logTime, nextPieceId } from '../log.js';
import { gainThalers } from '../thalers.js';

export function executeEmperorAction(data: GameData): void {
  const reward = ROUND_TRACK_REWARDS[data.round];
  const emperor = data.players[data.emperorPlayer];
  if (!emperor || emperor.dropped) {
    data.phase = 'phase_8_end_of_round';
    return;
  }
  const emperorLabel = `Emperor ${emperor.name}`;

  // Award VP & Thalers
  if (reward.vp > 0) {
    emperor.victoryPoints += reward.vp;
  }
  if (reward.thalers > 0) {
    gainThalers(emperor, reward.thalers);
  }

  data.log.push({
    round: data.round,
    phase: 'phase_7_emperor_action',
    player: emperor.id,
    message: `${emperorLabel} collects the Round ${data.round} reward: +${reward.vp} VP${reward.thalers > 0 ? `, +${reward.thalers} ${reward.thalers === 1 ? 'thaler' : 'thalers'}` : ''}.`,
    timestamp: logTime()
  });

  // Check if city placement or movement is needed
  if (reward.placeEmpireCity && data.empireCitiesInSupply > 0) {
    data.pendingDecision = {
      type: 'emperor_city_choice',
      activePlayers: [emperor.id],
      data: { action: 'place_empire_city' }
    };
    return;
  }

  if (reward.moveEmpireCity) {
    // Check if there is an empire city on the board to move
    let hasEmpireCity = false;
    for (const electorate of Object.values(data.electorates)) {
      if (electorate.citySpaces.some(c => c && c.player === 'empire')) {
        hasEmpireCity = true;
        break;
      }
    }

    if (hasEmpireCity) {
      data.pendingDecision = {
        type: 'emperor_city_choice',
        activePlayers: [emperor.id],
        data: { action: 'move_empire_city' }
      };
      return;
    }
  }

  // If no city placement/move, advance directly to Phase VIII
  data.phase = 'phase_8_end_of_round';
}

export function handleEmperorActionMove(data: GameData, move: Move, player: number): void {
  if (player !== data.emperorPlayer) {
    throw new Error('Only the Emperor can execute Emperor actions.');
  }

  switch (move.type) {
    case 'emperor_place_city': {
      if (data.empireCitiesInSupply <= 0) {
        throw new Error('No Empire Cities remaining in supply.');
      }
      const electorate = data.electorates[move.electorate];
      if (!electorate || electorate.isClosed) throw new Error('Invalid electorate.');
      if (move.spaceIndex < 0 || move.spaceIndex >= electorate.citySpaces.length) throw new Error('Invalid space.');
      if (electorate.citySpaces[move.spaceIndex] !== null) throw new Error('City space is occupied.');

      electorate.citySpaces[move.spaceIndex] = {
        id: nextPieceId(data, 'city-empire'),
        player: 'empire'
      };
      data.empireCitiesInSupply--;

      data.log.push({
        round: data.round,
        phase: 'phase_7_emperor_action',
        player,
        message: `Emperor ${data.players[player].name} placed an Empire City in ${electorate.name}.`,
        timestamp: logTime()
      });

      data.pendingDecision = null;
      data.phase = 'phase_8_end_of_round';
      break;
    }

    case 'emperor_move_city': {
      const fromE = data.electorates[move.from.electorate];
      const toE = data.electorates[move.to.electorate];
      if (!fromE || !toE || fromE.isClosed || toE.isClosed) throw new Error('Invalid electorate.');

      const city = fromE.citySpaces[move.from.spaceIndex];
      if (!city || city.player !== 'empire') throw new Error('Selected space does not contain an Empire City.');
      if (toE.citySpaces[move.to.spaceIndex] !== null) throw new Error('Destination space is occupied.');

      fromE.citySpaces[move.from.spaceIndex] = null;
      toE.citySpaces[move.to.spaceIndex] = city;

      data.log.push({
        round: data.round,
        phase: 'phase_7_emperor_action',
        player,
        message: `Emperor ${data.players[player].name} moved an Empire City from ${fromE.name} to ${toE.name}.`,
        timestamp: logTime()
      });

      data.pendingDecision = null;
      data.phase = 'phase_8_end_of_round';
      break;
    }

    default:
      throw new Error(`Unexpected move in Emperor Action phase: ${move.type}`);
  }
}
