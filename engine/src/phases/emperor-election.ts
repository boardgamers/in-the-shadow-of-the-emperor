/**
 * Phase VI: Elect Emperor logic
 */

import { featsOf, ROUNDS } from '../achievements.js';
import type { Aristocrat, ElectorateId, ElectorateState, GameData, Move } from '../types.js';
import { describeNoble, joinNames, knightOwner, plural, logTime, nextPieceId } from '../log.js';
import { canEnterSpace, pushOutKnight } from '../pushing.js';

export function isElectionNeeded(data: GameData): boolean {
  return data.rivalPlayer !== null && !data.players[data.rivalPlayer]?.dropped;
}

/**
 * Players who still have to cast a secret ballot. Only players with at least one
 * vote (the Pope card counts) take part; the Emperor and the Rival always count
 * as candidates and vote for themselves automatically.
 */
export function getPendingVoters(data: GameData): number[] {
  return data.players
    .filter(p => !p.dropped && p.id !== data.emperorPlayer && p.id !== data.rivalPlayer && p.vote === null)
    .filter(p => calculatePlayerVotes(data, p.id) > 0)
    .map(p => p.id);
}

export function handleElectionMove(data: GameData, move: Move, player: number): void {
  switch (move.type) {
    case 'select_election_card_target': {
      const pending = data.pendingDecision;
      const owner = pending?.activePlayers[0];
      if (pending?.type !== 'election_card_choice' || owner !== player) {
        throw new Error('Not waiting for your election card target selection.');
      }
      const choices = pending.data?.choices as { cardId: 'church_influence' | 'excommunication'; owner: number; electorateIds: ElectorateId[] }[];
      const index = pending.data?.index as number;
      const currentChoice = choices?.[index];
      if (!currentChoice || currentChoice.owner !== player) throw new Error('Invalid election card choice.');
      const chosenElectorates = (pending.data?.chosenElectorates as ElectorateId[] | undefined) ?? [];
      const electorate = data.electorates[move.electorate];
      if (!electorate || !currentChoice.electorateIds.includes(move.electorate) || chosenElectorates.includes(move.electorate)) {
        throw new Error('Choose an eligible electorate that has not already been selected.');
      }
      if (currentChoice.cardId === 'excommunication' && (electorate.isClosed || electorate.category !== 'secular')) {
        throw new Error('Excommunication must target an open secular electorate.');
      }
      if (currentChoice.cardId === 'excommunication') data.excommunicatedElectorate = move.electorate;
      else data.churchInfluenceElectorate = move.electorate;
      data.log.push({
        round: data.round,
        phase: 'phase_6_elect_emperor',
        player,
        message: currentChoice.cardId === 'excommunication'
          ? electorate.elector
            ? `${data.players[player].name} used Excommunication on ${electorate.name}: ${electorate.elector.player === player ? 'their own' : `${data.players[electorate.elector.player].name}'s`} Elector there cannot vote in this election.`
            : `${data.players[player].name} used Excommunication on ${electorate.name}, which has no Elector, so the card has no effect.`
          : electorate.elector
            ? `${data.players[player].name} used Church Influence on ${electorate.name}: ${electorate.elector.player === player ? 'their' : `${data.players[electorate.elector.player].name}'s`} Elector there gets +${plural(churchInfluenceVotes(electorate), 'vote')} (1 for the Elector plus 1 per matching aristocrat or knight).`
            : `${data.players[player].name} used Church Influence on ${electorate.name}, which has no Elector, so the card has no effect.`,
        timestamp: logTime()
      });

      chosenElectorates.push(move.electorate);
      let nextIndex = index + 1;
      while (nextIndex < choices.length) {
        const nextChoice = choices[nextIndex];
        const available = nextChoice.electorateIds.filter(id => !chosenElectorates.includes(id));
        if (available.length > 0) {
          pending.data = { ...pending.data, index: nextIndex, chosenElectorates };
          pending.activePlayers = [nextChoice.owner];
          break;
        }
        data.log.push({
          round: data.round,
          phase: 'phase_6_elect_emperor',
          player: nextChoice.owner,
          message: `${data.players[nextChoice.owner].name} could not use the ${nextChoice.cardId === 'excommunication' ? 'Excommunication' : 'Church Influence'} card: every eligible electorate was already chosen.`,
          timestamp: logTime()
        });
        nextIndex++;
      }
      if (nextIndex >= choices.length) data.pendingDecision = null;
      break;
    }

    case 'cast_vote': {
      // Must be 'emperor' or 'rival'
      if (move.vote !== 'emperor' && move.vote !== 'rival') {
        throw new Error('Vote must be "emperor" or "rival".');
      }

      // Emperor and Rival must vote for themselves
      if (player === data.emperorPlayer && move.vote !== 'emperor') {
        throw new Error('Current Emperor must vote for Emperor.');
      }
      if (player === data.rivalPlayer && move.vote !== 'rival') {
        throw new Error('Rival challenger must vote for Rival.');
      }

      const votes = calculatePlayerVotes(data, player);
      if (votes === 0 && player !== data.emperorPlayer && player !== data.rivalPlayer) {
        throw new Error('Players without votes do not take part in the election.');
      }
      data.players[player].vote = move.vote;
      data.log.push({
        round: data.round,
        phase: 'phase_6_elect_emperor',
        player,
        message: `${data.players[player].name} cast a secret ballot (${plural(votes, 'vote')}).`,
        timestamp: logTime()
      });

      if (data.pendingDecision && data.pendingDecision.type === 'secret_vote') {
        data.pendingDecision.activePlayers = data.pendingDecision.activePlayers.filter(id => id !== player);
        if (data.pendingDecision.activePlayers.length === 0) {
          data.pendingDecision = null;
        }
      }
      break;
    }

    case 'select_new_emperor_noble': {
      if (data.pendingDecision?.type !== 'emperor_noble_choice') {
        throw new Error('Not waiting for emperor noble selection.');
      }
      if (player !== data.emperorPlayer) {
        throw new Error('Only the new Emperor can select a noble for the throne.');
      }

      const electorate = data.electorates[move.electorate];
      if (!electorate || electorate.isClosed) throw new Error('Invalid electorate.');

      const piece = move.grayEminence ? electorate.grayEminence : electorate.aristocratSpaces[move.spaceIndex!];
      if (!piece || !('side' in piece) || (piece as Aristocrat).player !== player) {
        throw new Error('Must select your own aristocrat from an aristocrat space.');
      }

      if (move.grayEminence) electorate.grayEminence = null;
      else electorate.aristocratSpaces[move.spaceIndex!] = null;
      data.emperorNoble = piece as Aristocrat;

      data.log.push({
        round: data.round,
        phase: 'phase_6_elect_emperor',
        player,
        message: `Emperor ${data.players[player].name} moved their ${describeNoble(data.emperorNoble)} from ${electorate.name} to the throne.`,
        timestamp: logTime()
      });
      const dethronedNoble = data.pendingDecision.data?.dethronedNoble as Aristocrat | undefined;
      const dethronedPlayer = data.pendingDecision.data?.dethronedPlayer as number | undefined;
      if (dethronedNoble && dethronedPlayer !== undefined && !data.players[dethronedPlayer]?.dropped) {
        data.pendingDecision = {
          type: 'dethroned_emperor_choice',
          activePlayers: [dethronedPlayer],
          data: { noble: dethronedNoble }
        };
      } else {
        finishElection(data);
      }
      break;
    }

    case 'place_dethroned_emperor': {
      const pending = data.pendingDecision;
      if (pending?.type !== 'dethroned_emperor_choice' || pending.activePlayers[0] !== player) {
        throw new Error('Not waiting for your dethroned Emperor placement.');
      }
      const electorate = data.electorates[move.electorate];
      if (!electorate || electorate.isClosed || !Number.isInteger(move.spaceIndex)
        || move.spaceIndex < 0 || move.spaceIndex >= electorate.aristocratSpaces.length) {
        throw new Error('Invalid destination.');
      }
      const noble = pending.data?.noble as Aristocrat;
      if (!canEnterSpace(data, electorate, move.spaceIndex, noble)) {
        throw new Error('Choose an empty aristocrat space, or a Knight that can be pushed only when that electorate has no empty spaces.');
      }
      const pushedKnightOwner = pushOutKnight(data, electorate, move.spaceIndex)?.player;
      electorate.aristocratSpaces[move.spaceIndex] = noble;
      data.log.push({
        round: data.round,
        phase: 'phase_6_elect_emperor',
        player,
        message: `Former Emperor ${data.players[player].name}'s ${describeNoble(noble)} left the throne for ${electorate.name}${pushedKnightOwner !== undefined ? `, pushing ${knightOwner(data, pushedKnightOwner, player)} knight back to supply` : ''}.`,
        timestamp: logTime()
      });
      finishElection(data);
      break;
    }

    default:
      throw new Error(`Unexpected move in Election phase: ${move.type}`);
  }
}

export function executeEmperorElection(data: GameData): void {
  const emperor = data.emperorPlayer;
  const rival = data.rivalPlayer!;

  let emperorVotes = 0;
  let rivalVotes = 0;

  // Tally each player's voting power
  const breakdowns: Record<number, VoteBreakdown> = {};
  for (const p of data.players) {
    breakdowns[p.id] = votesBreakdown(data, p.id);
  }
  const voteOf = (playerId: number) =>
    data.players[playerId].vote || (playerId === emperor ? 'emperor' : playerId === rival ? 'rival' : 'emperor');

  for (const p of data.players) {
    if (p.dropped) continue;
    const votes = breakdowns[p.id].total;
    if (voteOf(p.id) === 'emperor') emperorVotes += votes;
    else rivalVotes += votes;
  }

  const sideDetails = (side: 'emperor' | 'rival') => {
    const voters = data.players
      .filter(p => !p.dropped && voteOf(p.id) === side && breakdowns[p.id].total > 0)
      .sort((a, b) => breakdowns[b.id].total - breakdowns[a.id].total || a.id - b.id);
    return voters.length ? ` (${voters.map(p => `${p.name} ${breakdowns[p.id].total}`).join(', ')})` : '';
  };

  const notes: string[] = [];
  for (const p of data.players) {
    if (p.dropped) continue;
    const extras: string[] = [];
    if (breakdowns[p.id].pope > 0) extras.push(`+${breakdowns[p.id].pope} from the Pope card`);
    if (breakdowns[p.id].churchInfluence > 0) extras.push(`+${breakdowns[p.id].churchInfluence} from Church Influence`);
    if (extras.length) notes.push(`${p.name}'s total includes ${joinNames(extras)}.`);
  }
  const abstainers = data.players.filter(p => !p.dropped && p.id !== emperor && p.id !== rival && breakdowns[p.id].total === 0);
  if (abstainers.length) {
    notes.push(`${joinNames(abstainers.map(p => p.name))} had no votes and did not take part.`);
  }
  if (data.excommunicatedElectorate && data.electorates[data.excommunicatedElectorate].elector) {
    const excommunicated = data.electorates[data.excommunicatedElectorate];
    notes.push(`The Elector of ${excommunicated.name} was excommunicated and did not vote.`);
  }

  data.log.push({
    round: data.round,
    phase: 'phase_6_elect_emperor',
    message: `Votes: Emperor ${data.players[emperor].name} ${emperorVotes}${sideDetails('emperor')}, Rival ${data.players[rival].name} ${rivalVotes}${sideDetails('rival')}.${notes.length ? ` ${notes.join(' ')}` : ''}`,
    timestamp: logTime()
  });

  // Rival needs strictly MORE votes to win
  if (rivalVotes > emperorVotes) {
    // Rival wins!
    const oldEmperor = emperor;
    const newEmperor = rival;
    data.emperorPlayer = newEmperor;
    const dethronedFeats = featsOf(data, oldEmperor);
    if (dethronedFeats) dethronedFeats.lostThrone = true;
    const winnerFeats = featsOf(data, newEmperor);
    if (winnerFeats) {
      winnerFeats.rivalWins++;
      winnerFeats.wasEmperor = true;
      if (data.round === ROUNDS) winnerFeats.wonThroneInFinalRound = true;
    }
    data.log.push({
      round: data.round,
      phase: 'phase_6_elect_emperor',
      player: newEmperor,
      message: `${data.players[newEmperor].name} wins the election ${rivalVotes} to ${emperorVotes} and becomes Emperor.`,
      timestamp: logTime()
    });

    // Award 1 VP to all who voted for the victor (the victor takes 0 VP)
    for (const p of data.players) {
      if (!p.dropped && p.id !== newEmperor && p.vote === 'rival' && breakdowns[p.id].total > 0) {
        p.victoryPoints += 1;
        const voterFeats = featsOf(data, p.id);
        if (voterFeats) voterFeats.winningVotes++;
        data.log.push({
          round: data.round,
          phase: 'phase_6_elect_emperor',
          player: p.id,
          message: `${p.name} gains 1 VP for voting for the winner.`,
          timestamp: logTime()
        });
      }
    }

    // Keep the old Emperor's noble aside until the new Emperor chooses their throne noble.
    const dethronedNoble = data.emperorNoble;
    data.emperorNoble = null;

    // Check if new Emperor has an aristocrat on the board to move
    let hasNobleOnBoard = false;
    for (const el of Object.values(data.electorates)) {
      if (el.isClosed) continue;
      if (el.aristocratSpaces.some(s => s && 'side' in s && (s as Aristocrat).player === newEmperor)) {
        hasNobleOnBoard = true;
        break;
      }
    }

    if (!hasNobleOnBoard) {
      // Place a Baron with life stage 45 on the throne from supply
      data.players[newEmperor].baronsInSupply = Math.max(0, data.players[newEmperor].baronsInSupply - 1);
      data.emperorNoble = {
        id: nextPieceId(data, `noble-${newEmperor}`),
        player: newEmperor,
        side: 'baron',
        age: 45
      };
      data.log.push({
        round: data.round,
        phase: 'phase_6_elect_emperor',
        player: newEmperor,
        message: `Emperor ${data.players[newEmperor].name} has no aristocrat on the board, so a 45-year-old Baron from their supply takes the throne.`,
        timestamp: logTime()
      });
      // Stay in Phase VI: the former Emperor's placement is a Phase VI move, and
      // finishElection() moves on to Phase VII once it is done.
      data.pendingDecision = null;
      if (dethronedNoble) requestDethronedPlacement(data, oldEmperor, dethronedNoble);
      else finishElection(data);
    } else {
      // Set pending decision for new Emperor to pick noble for throne
      data.pendingDecision = {
        type: 'emperor_noble_choice',
        activePlayers: [newEmperor],
        data: { dethronedNoble, dethronedPlayer: oldEmperor }
      };
    }
  } else {
    // Current Emperor retains throne!
    const loserFeats = featsOf(data, rival);
    if (loserFeats) loserFeats.rivalLosses++;
    data.log.push({
      round: data.round,
      phase: 'phase_6_elect_emperor',
      player: emperor,
      message: emperorVotes === rivalVotes
        ? `The vote is tied ${emperorVotes} to ${rivalVotes}; a tie goes to the Emperor, so ${data.players[emperor].name} keeps the throne.`
        : `Emperor ${data.players[emperor].name} keeps the throne, ${emperorVotes} votes to ${rivalVotes}.`,
      timestamp: logTime()
    });
    for (const p of data.players) {
      if (!p.dropped && p.id !== emperor && p.vote === 'emperor' && breakdowns[p.id].total > 0) {
        p.victoryPoints += 1;
        const voterFeats = featsOf(data, p.id);
        if (voterFeats) voterFeats.winningVotes++;
        data.log.push({
          round: data.round,
          phase: 'phase_6_elect_emperor',
          player: p.id,
          message: `${p.name} gains 1 VP for voting for the winner.`,
          timestamp: logTime()
        });
      }
    }


    data.phase = 'phase_7_emperor_action';
    data.pendingDecision = null;
    data.rivalPlayer = null;
    data.excommunicatedElectorate = null;
    data.churchInfluenceElectorate = null;
    for (const p of data.players) p.vote = null;
  }
}

export interface VoteBreakdown {
  total: number;
  pope: number;
  churchInfluence: number;
}

/** Extra votes Church Influence gives the elector of a spiritual electorate. */
export function churchInfluenceVotes(electorate: ElectorateState): number {
  const owner = electorate.elector?.player;
  if (owner === undefined) return 0;
  // The elector and every matching-color aristocrat or knight in the Archdiocese
  // each add one vote for the elector's owner.
  let matchingPieces = 1;
  for (const piece of electorate.aristocratSpaces) {
    if (piece && piece.player === owner) matchingPieces++;
  }
  for (const knight of electorate.castleSpaces) {
    if (knight?.player === owner) matchingPieces++;
  }
  return matchingPieces;
}

export function votesBreakdown(data: GameData, playerId: number): VoteBreakdown {
  let votes = 0;

  // 1 vote per Elector held
  for (const electorate of Object.values(data.electorates)) {
    if (electorate.isClosed) continue;
    if (electorate.elector && electorate.elector.player === playerId) {
      // Excommunicated electors do not vote
      if (electorate.id === data.excommunicatedElectorate) continue;
      votes += 1;

      // Bohemia privilege: +1 extra vote (total 2)
      if (electorate.id === 'bohemia') {
        votes += 1;
      }
    }
  }

  // Action cards: Pope (+1 vote)
  let pope = 0;
  const pState = data.players[playerId];
  if (pState.actionCardsInPlay.includes('pope') || pState.actionCardsUsedThisRound.includes('pope')) {
    pope = 1;
  }

  let churchInfluence = 0;
  if (data.churchInfluenceElectorate) {
    const electorate = data.electorates[data.churchInfluenceElectorate];
    if (!electorate.isClosed && electorate.elector?.player === playerId) {
      churchInfluence = churchInfluenceVotes(electorate);
    }
  }

  return { total: votes + pope + churchInfluence, pope, churchInfluence };
}

function calculatePlayerVotes(data: GameData, playerId: number): number {
  return votesBreakdown(data, playerId).total;
}

function requestDethronedPlacement(data: GameData, oldEmperor: number, noble: Aristocrat): void {
  data.pendingDecision = {
    type: 'dethroned_emperor_choice',
    activePlayers: [oldEmperor],
    data: { noble }
  };
}

export function finishElection(data: GameData): void {
  data.pendingDecision = null;
  data.rivalPlayer = null;
  data.excommunicatedElectorate = null;
  data.churchInfluenceElectorate = null;
  for (const player of data.players) player.vote = null;
  data.phase = 'phase_7_emperor_action';
}
