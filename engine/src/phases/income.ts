/**
 * Phase I: Income logic
 */

import { basicIncome } from '../income.js';
import { GameData } from '../types.js';
import { plural, logTime } from '../log.js';
import { gainThalers, thalerCap } from '../thalers.js';

export function executeIncomePhase(data: GameData): GameData {
  const logEntries: { player: number; message: string }[] = [];

  for (const player of data.players) {
    if (player.dropped) continue;
    const income = basicIncome(player);
    let cityCount = 0;
    let foreignCitiesInElectorates = 0;
    let saxonyBonus = 0;

    // Check cities and electorates across the board
    for (const electorate of Object.values(data.electorates)) {
      if (electorate.isClosed) continue;

      // Check player's own cities
      for (const city of electorate.citySpaces) {
        if (city && city.player === player.id) {
          cityCount++;
        }
      }

      // Check foreign cities in electorates where player is the Elector
      if (electorate.elector && electorate.elector.player === player.id) {
        for (const city of electorate.citySpaces) {
          if (city && city.player !== player.id && city.player !== 'empire') {
            foreignCitiesInElectorates++;
          }
        }

        // Saxony privilege: +2 thalers in Phase I
        if (electorate.id === 'saxony') {
          saxonyBonus = 2;
        }
      }
    }

    const totalIncome = income + cityCount + foreignCitiesInElectorates + saxonyBonus;
    const prevThalers = player.thalers;
    const gained = gainThalers(player, totalIncome);
    const lostToCap = totalIncome - gained;

    const parts = [`${income} basic`];
    if (cityCount > 0) parts.push(`${plural(cityCount, 'own city', 'own cities')}`);
    if (foreignCitiesInElectorates > 0) parts.push(`${plural(foreignCitiesInElectorates, 'foreign city', 'foreign cities')} under their Electors`);
    if (saxonyBonus > 0) parts.push(`${saxonyBonus} Saxony privilege`);

    const notes: string[] = [];
    if (prevThalers > 0) notes.push(`${prevThalers} carried over`);
    if (lostToCap > 0) notes.push(`capped at ${thalerCap(player)}, ${lostToCap} lost`);

    logEntries.push({
      player: player.id,
      message: `${player.name} received ${totalIncome} thalers (${parts.join(', ')}). Now has ${player.thalers}${notes.length ? ` (${notes.join('; ')})` : ''}.`
    });
  }

  data.phase = 'phase_2_aging';
  for (const entry of logEntries) {
    data.log.push({
      round: data.round,
      phase: 'phase_1_income',
      player: entry.player,
      message: entry.message,
      timestamp: logTime()
    });
  }

  return data;
}
