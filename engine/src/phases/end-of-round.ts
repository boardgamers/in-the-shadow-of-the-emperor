/**
 * Phase VIII: End of Round logic
 */

import { recordEndOfRoundFeats } from '../achievements.js';
import { ACTION_CARDS } from '../constants.js';
import type { ActionCardId, GameData } from '../types.js';
import { addLog, joinNames, standings } from '../log.js';

export function executeEndOfRound(data: GameData): void {
  recordEndOfRoundFeats(data);

  // 1. Transfer current-round action cards to in-play for descendants in next round
  for (const player of data.players) {
    if (player.dropped) {
      player.actionCardsInPlay = [];
      player.actionCardsUsedThisRound = [];
      player.hasPassedActionPhase = true;
      player.vote = null;
    } else {
      player.actionCardsInPlay = [...player.actionCardsUsedThisRound];
      player.actionCardsUsedThisRound = [];
      player.hasPassedActionPhase = false;
      player.vote = null;
    }
  }

  // 2. Reset electorate privilege usage
  for (const electorate of Object.values(data.electorates)) {
    electorate.privilegeUsed = false;
  }

  // 3. Replenish card supply for next round
  const numPlayers = data.players.length;
  for (const [cardId, def] of Object.entries(ACTION_CARDS)) {
    const cId = cardId as ActionCardId;
    if (numPlayers === 4) {
      data.cardSupply[cId] = def.counts.fourPlayers;
    } else if (numPlayers === 3) {
      data.cardSupply[cId] = def.counts.threePlayers;
    } else {
      data.cardSupply[cId] = def.counts.twoPlayers;
    }
  }

  data.rivalPlayer = null;
  data.excommunicatedElectorate = null;
  data.churchInfluenceElectorate = null;
  data.pendingDecision = null;

  // 4. Check if game is over (ends after round 5)
  if (data.round >= 5) {
    data.phase = 'game_ended';

    // Find winner
    let maxVp = -1;
    let winners: number[] = [];
    for (const p of data.players) {
      if (p.victoryPoints > maxVp) {
        maxVp = p.victoryPoints;
        winners = [p.id];
      } else if (p.victoryPoints === maxVp) {
        winners.push(p.id);
      }
    }

    const winnerText = winners.length === 1
      ? `${data.players[winners[0]].name} wins with ${maxVp} VP!`
      : `${joinNames(winners.map(id => data.players[id].name))} share the win with ${maxVp} VP!`;
    addLog(data, 'game_ended', `Game over after Round 5. ${winnerText} Final standings: ${standings(data)}.`, undefined, { kind: 'header' });
    return;
  }

  // 5. Advance to next round
  addLog(data, 'phase_8_end_of_round', `End of Round ${data.round}. Standings: ${standings(data)}.`);
  data.round++;
  data.phase = 'phase_1_income';
  data.activePlayerIndex = data.emperorPlayer;

  addLog(data, 'phase_1_income', `Round ${data.round} begins.`, undefined, { kind: 'header' });
}
