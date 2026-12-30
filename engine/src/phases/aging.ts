/**
 * Phase II: Aging logic
 */

import { featsOf } from '../achievements.js';
import { Aristocrat, GameData, GamePhase, LifeStage, Move } from '../types.js';
import { addLog, describeNoble, joinNames, plural, logTime, nextPieceId } from '../log.js';


export function executeAgingPhase(data: GameData): GameData {
  const deathsByPlayer: Record<number, { location: string; isElector: boolean; side: Aristocrat['side'] }[]> = {};
  for (const p of data.players) deathsByPlayer[p.id] = [];

  function ageAristocrat(
    noble: Aristocrat | null,
    location: string,
    isElector = false
  ): Aristocrat | null {
    if (!noble) return null;
    if (noble.age === 45) {
      // Dies of old age
      deathsByPlayer[noble.player].push({ location, isElector, side: noble.side });
      const owner = data.players.find(p => p.id === noble.player);
      if (owner) owner.baronsInSupply++;
      return null;
    }
    const nextAgeMap: Record<LifeStage, LifeStage> = {
      15: 25,
      25: 35,
      35: 45,
      45: 45
    };
    return {
      ...noble,
      age: nextAgeMap[noble.age]
    };
  }

  // 1. Age Emperor
  let emperorDied = false;
  if (data.emperorNoble) {
    if (data.emperorNoble.age === 45) {
      emperorDied = true;
      deathsByPlayer[data.emperorNoble.player].push({ location: 'Throne', isElector: false, side: data.emperorNoble.side });
      const owner = data.players.find(p => p.id === data.emperorNoble!.player);
      if (owner) owner.baronsInSupply++;
      data.emperorNoble = null;
    } else {
      data.emperorNoble = ageAristocrat(data.emperorNoble, 'Throne');
    }
  }

  // 2. Age all Electorates (Electors & Aristocrat Spaces)
  for (const electorate of Object.values(data.electorates)) {
    if (electorate.isClosed) continue;

    // Age elector
    const shortName = electorate.name;
    electorate.elector = ageAristocrat(electorate.elector, shortName, true);
    electorate.grayEminence = ageAristocrat(electorate.grayEminence ?? null, shortName);

    // Age aristocrat spaces
    for (let i = 0; i < electorate.aristocratSpaces.length; i++) {
      const piece = electorate.aristocratSpaces[i];
      if (piece && 'side' in piece) {
        // It's an Aristocrat (not a Knight)
        electorate.aristocratSpaces[i] = ageAristocrat(piece as Aristocrat, shortName);
      }
    }
  }

  // 3. Log the deaths, then replace the Emperor if they died
  const totalDeaths = data.players.reduce((sum, player) => sum + deathsByPlayer[player.id].length, 0);
  addLog(
    data,
    'phase_2_aging',
    totalDeaths === 0
      ? 'All aristocrats aged 10 years. No one died of old age.'
      : `All aristocrats aged 10 years. ${plural(totalDeaths, 'aristocrat')} died of old age.`
  );
  for (const player of data.players) {
    const deaths = deathsByPlayer[player.id];
    if (deaths.length === 0) continue;
    const feats = featsOf(data, player.id);
    if (feats) feats.mostAgingDeaths = Math.max(feats.mostAgingDeaths, deaths.length);
    // Group identical losses: "2 Barons in Marquessate of Brandenburg", not the same phrase twice.
    const groups = new Map<string, { kind: string; location: string; count: number; single: string }>();
    const details: (string | { kind: string; location: string; count: number; single: string })[] = [];
    for (const death of deaths) {
      const kind = death.side === 'couple' ? 'Couple' : 'Baron';
      if (death.location === 'Throne') { details.push(`the Emperor (${kind})`); continue; }
      if (death.isElector) { details.push(`the Elector of ${death.location} (${kind})`); continue; }
      const key = `${kind}|${death.location}`;
      const group = groups.get(key);
      if (group) { group.count++; continue; }
      const entry = { kind, location: death.location, count: 1, single: `a ${kind} in ${death.location}` };
      groups.set(key, entry);
      details.push(entry);
    }
    const phrases = details.map(detail => typeof detail === 'string'
      ? detail
      : detail.count === 1 ? detail.single : `${detail.count} ${detail.kind}s in ${detail.location}`);
    addLog(data, 'phase_2_aging', `${player.name} lost ${joinNames(phrases)}.`, player.id);
  }

  if (emperorDied) {
    replaceEmperorAfterDeath(data, data.emperorPlayer, 'phase_2_aging');
  }

  data.phase = 'phase_3_descendants';
  return data;
}

export function replaceEmperorAfterDeath(data: GameData, emperorPlayerId: number, phase: GamePhase): void {
  const emperorPlayer = data.players[emperorPlayerId];
  if (!emperorPlayer || emperorPlayer.dropped) return;
  const eligibleSpaces: { electorate: string; spaceIndex?: number; grayEminence?: boolean }[] = [];
  for (const electorate of Object.values(data.electorates)) {
    if (electorate.isClosed) continue;
    if (electorate.grayEminence?.player === emperorPlayerId) {
      eligibleSpaces.push({ electorate: electorate.id, grayEminence: true });
    }
    for (let i = 0; i < electorate.aristocratSpaces.length; i++) {
      const piece = electorate.aristocratSpaces[i];
      if (piece && 'side' in piece && piece.player === emperorPlayerId) {
        eligibleSpaces.push({ electorate: electorate.id, spaceIndex: i });
      }
    }
  }

  // Only aristocrats in board spaces are eligible; electors cannot ascend to the throne.
  if (eligibleSpaces.length > 0) {
    if (eligibleSpaces.length === 1) {
      const soleOption = eligibleSpaces[0];
      const electorate = data.electorates[soleOption.electorate as keyof typeof data.electorates];
      const noble = soleOption.grayEminence ? electorate.grayEminence! : electorate.aristocratSpaces[soleOption.spaceIndex!] as Aristocrat;
      if (soleOption.grayEminence) electorate.grayEminence = null;
      else electorate.aristocratSpaces[soleOption.spaceIndex!] = null;
      data.emperorNoble = noble;
      data.log.push({
        round: data.round,
        phase,
        player: emperorPlayerId,
        message: `${emperorPlayer.name}'s only eligible aristocrat, their ${describeNoble(noble)} from ${electorate.name}, took the throne.`,
        timestamp: logTime()
      });
      return;
    }

    data.pendingDecision = {
      type: 'emperor_succession_choice',
      activePlayers: [emperorPlayerId],
      data: { eligibleSpaces, phase }
    };
    return;
  }

  if (emperorPlayer.baronsInSupply > 0) emperorPlayer.baronsInSupply--;
  data.emperorNoble = {
    id: nextPieceId(data, 'noble-emperor'),
    player: emperorPlayerId,
    side: 'baron',
    age: 45
  };
  data.log.push({
    round: data.round,
    phase,
    player: emperorPlayerId,
    message: `${emperorPlayer.name} had no aristocrat on the board, so a 45-year-old Baron from their supply took the throne.`,
    timestamp: logTime()
  });
}

export function handleEmperorSuccessionMove(data: GameData, move: Move, player: number): void {
  if (move.type !== 'select_emperor_successor' || data.pendingDecision?.type !== 'emperor_succession_choice') {
    throw new Error('Not waiting for an Emperor successor selection.');
  }
  if (data.pendingDecision.activePlayers[0] !== player || player !== data.emperorPlayer) {
    throw new Error('Only the Emperor player can choose their successor.');
  }

  const electorate = data.electorates[move.electorate];
  if (!electorate || electorate.isClosed || (!move.grayEminence && !Number.isInteger(move.spaceIndex))) {
    throw new Error('Choose an eligible aristocrat from the board.');
  }
  const piece = move.grayEminence ? electorate.grayEminence : electorate.aristocratSpaces[move.spaceIndex!];
  if (!piece || !('side' in piece) || piece.player !== player) {
    throw new Error('The chosen space must contain one of your aristocrats, not an elector.');
  }
  const successor = piece as Aristocrat;

  if (move.grayEminence) electorate.grayEminence = null;
  else electorate.aristocratSpaces[move.spaceIndex!] = null;
  data.emperorNoble = successor;
  // Log under the phase the Emperor died in (Phase II aging, or a Phase IV Doctor),
  // not the phase the game moved on to while waiting for this choice.
  const deathPhase = (data.pendingDecision?.data?.phase as GamePhase | undefined) ?? data.phase;
  data.pendingDecision = null;
  data.log.push({
    round: data.round,
    phase: deathPhase,
    player,
    message: `${data.players[player].name} chose their ${describeNoble(successor)} from ${electorate.name} to take the throne.`,
    timestamp: logTime()
  });
}
