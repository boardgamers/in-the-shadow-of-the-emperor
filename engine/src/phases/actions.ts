/**
 * Phase IV: Actions logic
 */

import { featsOf, recordCastleFeat } from '../achievements.js';
import { ACTION_CARDS, ELECTORATES } from '../constants.js';
import type {
  ActionCardId,
  Aristocrat,
  ElectorateId,
  ElectorateState,
  GameData,
  GameLogItem,
  Knight,
  Move,
  PlayerState
} from '../types.js';
import { replaceEmperorAfterDeath } from './aging.js';
import { describeNoble, knightOwner, nobleKind, logTime, nextPieceId } from '../log.js';
import { assertCanEnterSpace, pushOutKnight } from '../pushing.js';

const TRIER_REPLAYABLE_CARDS: ActionCardId[] = [
  'doctor',
  'move',
  'permit',
  'ordinance',
  'promotion',
  'foreign_kings_daughter',
  'indulgence'
];

export function startActionPhase(data: GameData): void {
  // If no active player or current active player has already passed or dropped, advance to next
  const active = data.players[data.activePlayerIndex];
  if (!active || active.hasPassedActionPhase || active.dropped) {
    advanceToNextActionPlayer(data);
  }
}

export function handleActionMove(data: GameData, move: Move, player: number): void {
  const pState = data.players[player];

  switch (move.type) {
    case 'pass_action_phase': {
      pState.hasPassedActionPhase = true;
      data.log.push({
        round: data.round,
        phase: 'phase_4_actions',
        player,
        message: `${pState.name} passed.`,
        timestamp: logTime()
      });
      advanceToNextActionPlayer(data);
      break;
    }

    case 'place_or_move_knight': {
      if (pState.thalers < 1) {
        throw new Error('Not enough thalers to place or move a knight (costs 1 thaler).');
      }

      const toElectorate = data.electorates[move.to.electorate];
      if (!toElectorate || toElectorate.isClosed) {
        throw new Error('Destination electorate is closed or invalid.');
      }

      // Check destination space
      if (move.to.spaceType === 'castle') {
        if (move.to.spaceIndex < 0 || move.to.spaceIndex >= toElectorate.castleSpaces.length) {
          throw new Error('Invalid castle space index.');
        }
        if (toElectorate.castleSpaces[move.to.spaceIndex] !== null) {
          throw new Error('Destination castle space is occupied.');
        }
      } else {
        if (move.to.spaceIndex < 0 || move.to.spaceIndex >= toElectorate.aristocratSpaces.length) {
          throw new Error('Invalid aristocrat space index.');
        }
        assertCanEnterSpace(data, toElectorate, move.to.spaceIndex, { player });
      }

      // Logged after the action itself, which is what causes the push.
      let pushLog: GameLogItem | null = null;

      // If moving from board
      if (move.from) {
        const fromElectorate = data.electorates[move.from.electorate];
        if (!fromElectorate) throw new Error('Source electorate invalid.');

        let knightPiece: Knight | null = null;
        if (move.from.spaceType === 'castle') {
          knightPiece = fromElectorate.castleSpaces[move.from.spaceIndex];
          if (!knightPiece || knightPiece.player !== player) throw new Error('Not your knight.');
          fromElectorate.castleSpaces[move.from.spaceIndex] = null;
        } else {
          const piece = fromElectorate.aristocratSpaces[move.from.spaceIndex];
          if (!piece || ('side' in piece) || (piece as Knight).player !== player) {
            throw new Error('Not your knight.');
          }
          knightPiece = piece as Knight;
          fromElectorate.aristocratSpaces[move.from.spaceIndex] = null;
        }

        // Place at destination
        if (move.to.spaceType === 'castle') {
          toElectorate.castleSpaces[move.to.spaceIndex] = knightPiece;
          recordCastleFeat(data, player);
        } else {
          pushLog = pushOutKnightWithLog(data, toElectorate, move.to.spaceIndex, player);
          toElectorate.aristocratSpaces[move.to.spaceIndex] = knightPiece;
        }

        pState.thalers -= 1;
        data.log.push({
          round: data.round,
          phase: 'phase_4_actions',
          player,
          message: fromElectorate.id === toElectorate.id
            ? `${data.players[player].name} moved a knight within ${toElectorate.name} from ${move.from.spaceType === 'castle' ? 'a castle' : 'an aristocrat space'} to ${move.to.spaceType === 'castle' ? 'a castle' : 'an aristocrat space'} (-1 thaler).`
            : `${data.players[player].name} moved a knight from ${fromElectorate.name} to ${toElectorate.name} (-1 thaler).`,
          timestamp: logTime()
        });
      } else {
        // Placing from supply
        if (pState.knightsInSupply <= 0) {
          throw new Error('No knights in supply to place.');
        }
        pState.knightsInSupply--;
        pState.thalers -= 1;

        const newKnight: Knight = {
          id: nextPieceId(data, `knight-${player}`),
          player
        };

        if (move.to.spaceType === 'castle') {
          toElectorate.castleSpaces[move.to.spaceIndex] = newKnight;
          recordCastleFeat(data, player);
        } else {
          pushLog = pushOutKnightWithLog(data, toElectorate, move.to.spaceIndex, player);
          toElectorate.aristocratSpaces[move.to.spaceIndex] = newKnight;
        }

        data.log.push({
          round: data.round,
          phase: 'phase_4_actions',
          player,
          message: `${data.players[player].name} placed a knight ${move.to.spaceType === 'castle' ? 'in a castle of' : 'in'} ${toElectorate.name} (-1 thaler).`,
          timestamp: logTime()
        });
      }
      if (pushLog) data.log.push(pushLog);

      advanceToNextActionPlayer(data);
      break;
    }

    case 'use_privilege': {
      const electorate = data.electorates[move.electorate];
      if (!electorate || electorate.isClosed) {
        throw new Error('Invalid or closed electorate.');
      }
      if (!electorate.elector || electorate.elector.player !== player) {
        throw new Error('You are not the Elector of this territory.');
      }
      if (electorate.privilegeUsed) {
        throw new Error('This privilege has already been used this round.');
      }

      executePrivilege(data, move.electorate, player, move.targetData);
      electorate.privilegeUsed = true;
      advanceToNextActionPlayer(data);
      break;
    }

    case 'buy_action_card': {
      const cardDef = ACTION_CARDS[move.cardId];
      if (!cardDef) throw new Error('Unknown card.');

      // Cost check (Permit has variable cost 3 for Baron or 5 for Couple)
      let cost = cardDef.cost;
      if (move.cardId === 'permit') {
        const side = move.targetData?.side === 'couple' ? 'couple' : 'baron';
        cost = side === 'couple' ? 5 : 3;
      }

      if (pState.thalers < cost) {
        throw new Error(`Not enough thalers. Cost is ${cost}, player has ${pState.thalers}.`);
      }

      // Check card availability in supply (except knight which is unlimited reminder)
      if (move.cardId !== 'knight') {
        if (data.cardSupply[move.cardId] <= 0) {
          throw new Error(`No ${cardDef.name} cards remaining in supply this round.`);
        }
      }

      // Special card restrictions:
      if (move.cardId === 'rival') {
        if (player === data.emperorPlayer) {
          throw new Error('The current Emperor cannot take the Rival card.');
        }
      }
      if (move.cardId === 'gray_eminence') {
        const brandenburg = data.electorates['brandenburg'];
        if (!brandenburg || brandenburg.isClosed || !brandenburg.elector || brandenburg.elector.player !== player) {
          throw new Error('Only the Elector of Brandenburg may take Gray Eminence.');
        }
        if (brandenburg.privilegeUsed) {
          throw new Error('Brandenburg privilege has already been used this round.');
        }
      }
      if (move.cardId === 'promotion' && !hasPromotableKnight(data, player)) {
        throw new Error('Promotion requires one of your knights on an aristocrat space.');
      }

      // Execute card effect
      executeCardEffect(data, move.cardId, player, move.targetData);

      // Pay thalers
      pState.thalers -= cost;

      // Card tracking
      if (move.cardId !== 'knight') {
        data.cardSupply[move.cardId]--;
        pState.actionCardsUsedThisRound.push(move.cardId);
      }
      if (move.cardId === 'gray_eminence') {
        data.electorates['brandenburg'].privilegeUsed = true;
      }

      // If rival was taken, player's Phase IV ends immediately
      if (move.cardId === 'rival') {
        data.rivalPlayer = player;
        pState.hasPassedActionPhase = true;
        data.log.push({
          round: data.round,
          phase: 'phase_4_actions',
          player,
          message: `${data.players[player].name} took the Rival card and will challenge Emperor ${data.players[data.emperorPlayer].name} in Phase VI. ${data.players[player].name} takes no more actions this round.`,
          timestamp: logTime()
        });
      }

      advanceToNextActionPlayer(data);
      break;
    }

    default:
      throw new Error(`Unexpected move in Action phase: ${move.type}`);
  }
}

function executeCardEffect(
  data: GameData,
  cardId: ActionCardId,
  player: number,
  targetData?: Record<string, unknown>,
  via?: string
): void {
  const pState = data.players[player];
  const name = pState.name;
  const feats = featsOf(data, player);
  // "Ruby used Doctor" or "Ruby used Doctor (free, Köln privilege)"
  const used = (cardName: string) => `${name} used ${cardName}${via ? ` (${via})` : ''}`;

  switch (cardId) {
    case 'rival':
      // Handled in caller
      break;

    case 'indulgence':
      pState.victoryPoints += 1;
      if (feats && !feats.indulgenceRounds.includes(data.round)) feats.indulgenceRounds.push(data.round);
      data.log.push({
        round: data.round,
        phase: 'phase_4_actions',
        player,
        message: `${used('Indulgence')} (+1 VP).`,
        timestamp: logTime()
      });
      break;

    case 'ordinance': {
      // Place city
      if (pState.citiesInSupply <= 0) {
        throw new Error('No cities remaining in supply.');
      }
      const electorateId = targetData?.electorate as ElectorateId;
      const electorate = data.electorates[electorateId];
      if (!electorate || electorate.isClosed) throw new Error('Invalid electorate.');

      const spaceIndex = Number(targetData?.spaceIndex);
      if (spaceIndex < 0 || spaceIndex >= electorate.citySpaces.length) throw new Error('Invalid city space.');
      if (electorate.citySpaces[spaceIndex] !== null) throw new Error('City space occupied.');

      electorate.citySpaces[spaceIndex] = {
        id: nextPieceId(data, `city-${player}`),
        player
      };
      pState.citiesInSupply--;

      // Scoring: 1st/2nd city = 1 VP, 3rd city = 2 VP
      const citiesPlaced = 3 - pState.citiesInSupply;
      const vpEarned = citiesPlaced === 3 ? 2 : 1;
      pState.victoryPoints += vpEarned;

      data.log.push({
        round: data.round,
        phase: 'phase_4_actions',
        player,
        message: `${used('Ordinance')} to build their ${['first', 'second', 'third'][citiesPlaced - 1] ?? `#${citiesPlaced}`} city in ${electorate.name} (+${vpEarned} VP).`,
        timestamp: logTime()
      });
      break;
    }

    case 'permit': {
      const side = (targetData?.side === 'couple' ? 'couple' : 'baron') as 'baron' | 'couple';
      if (pState.baronsInSupply <= 0) throw new Error('No barons in supply.');

      const electorateId = targetData?.electorate as ElectorateId;
      const spaceIndex = Number(targetData?.spaceIndex);
      const electorate = data.electorates[electorateId];
      if (!electorate || electorate.isClosed) throw new Error('Invalid electorate.');
      if (spaceIndex < 0 || spaceIndex >= electorate.aristocratSpaces.length) throw new Error('Invalid space.');

      assertCanEnterSpace(data, electorate, spaceIndex, { player, side });
      // Logged after the action itself, which is what causes the push.
      const pushLog = pushOutKnightWithLog(data, electorate, spaceIndex, player);

      pState.baronsInSupply--;
      electorate.aristocratSpaces[spaceIndex] = {
        id: nextPieceId(data, `noble-${player}`),
        player,
        side,
        age: 15
      };

      data.log.push({
        round: data.round,
        phase: 'phase_4_actions',
        player,
        message: `${used('Permit')} to place a 15-year-old ${side === 'couple' ? 'Couple' : 'Baron'} in ${electorate.name}.`,
        timestamp: logTime()
      });
      if (pushLog) data.log.push(pushLog);
      break;
    }

    case 'doctor': {
      // Rejuvenate own or age opponent
      const electorateId = targetData?.electorate as ElectorateId;
      const spaceIndex = Number(targetData?.spaceIndex);
      const isElectorSlot = targetData?.isElectorSlot === true;
      const isEmperorTarget = targetData?.isEmperor === true;
      const electorate = isEmperorTarget ? null : data.electorates[electorateId];
      if (isEmperorTarget && !data.emperorNoble) throw new Error('There is no Emperor noble to target.');
      if (!isEmperorTarget && (!electorate || electorate.isClosed)) throw new Error('Invalid electorate.');

      let noble: Aristocrat | null = isEmperorTarget ? data.emperorNoble : null;
      if (!isEmperorTarget && isElectorSlot) {
        noble = electorate!.elector;
      } else if (!isEmperorTarget) {
        const piece = electorate!.aristocratSpaces[spaceIndex];
        if (piece && 'side' in piece) noble = piece as Aristocrat;
      }
      if (!noble) throw new Error('No aristocrat selected.');
      const ageBefore = noble.age;
      const isElector = !isEmperorTarget && isElectorSlot;
      // "Sapphire's Baron (Elector) in Köln" / "Emperor Ruby (Baron)"
      const target = isEmperorTarget
        ? `${noble.player === player ? 'their own Emperor' : `Emperor ${data.players[noble.player].name}`} (${nobleKind(noble)})`
        : `${noble.player === player ? 'their' : `${data.players[noble.player].name}'s`} ${nobleKind(noble)}${isElector ? ' (Elector)' : ''} in ${electorate!.name}`;

      if (noble.player === player) {
        if (noble.age <= 15) {
          throw new Error('Cannot use Doctor on your own 15-year-old noble (already at minimum age).');
        }
        if (feats) feats.doctorHeals++;
        // Rejuvenate (-10 years, min 15)
        if (noble.age === 45) noble.age = 35;
        else if (noble.age === 35) noble.age = 25;
        else if (noble.age === 25) noble.age = 15;

        data.log.push({
          round: data.round,
          phase: 'phase_4_actions',
          player,
          message: `${used('Doctor')} on ${target}: age ${ageBefore} → ${noble.age}.`,
          timestamp: logTime()
        });
      } else {
        if (feats) feats.doctorHarms++;
        // Age opponent (+10 years, 45 dies)
        if (noble.age === 15) noble.age = 25;
        else if (noble.age === 25) noble.age = 35;
        else if (noble.age === 35) noble.age = 45;
        else if (noble.age === 45) {
          // Dies: log before a possible Emperor succession so the order reads naturally
          data.log.push({
            round: data.round,
            phase: 'phase_4_actions',
            player,
            message: `${used('Doctor')} on ${target}, who was already 45 and died.${isElector ? ` The Elector seat of ${electorate!.name} is now empty.` : ''}`,
            timestamp: logTime()
          });
          if (feats) {
            feats.doctorKills++;
            if (isEmperorTarget) feats.emperorKills++;
          }
          data.players[noble.player].baronsInSupply++;
          if (isEmperorTarget) data.emperorNoble = null;
          else if (isElectorSlot) electorate!.elector = null;
          else electorate!.aristocratSpaces[spaceIndex] = null;
          if (isEmperorTarget && noble.player === data.emperorPlayer) {
            replaceEmperorAfterDeath(data, noble.player, 'phase_4_actions');
          }
          return;
        }

        data.log.push({
          round: data.round,
          phase: 'phase_4_actions',
          player,
          message: `${used('Doctor')} on ${target}: age ${ageBefore} → ${noble.age}.`,
          timestamp: logTime()
        });
      }
      break;
    }

    case 'promotion': {
      // Replace knight on aristocrat space with Baron age 15
      if (!hasPromotableKnight(data, player)) {
        throw new Error('Promotion requires one of your knights on an aristocrat space.');
      }
      if (pState.baronsInSupply <= 0) throw new Error('No barons in supply.');
      const electorateId = targetData?.electorate as ElectorateId;
      const electorate = data.electorates[electorateId];
      if (!electorate || electorate.isClosed) throw new Error('Invalid electorate.');

      const spaceIndex = Number(targetData?.spaceIndex);

      const piece = electorate.aristocratSpaces[spaceIndex];
      if (!piece || ('side' in piece) || (piece as Knight).player !== player) {
        throw new Error('Space must contain your own knight.');
      }

      pState.knightsInSupply++;
      pState.baronsInSupply--;
      electorate.aristocratSpaces[spaceIndex] = {
        id: nextPieceId(data, `noble-${player}`),
        player,
        side: 'baron',
        age: 15
      };

      data.log.push({
        round: data.round,
        phase: 'phase_4_actions',
        player,
        message: `${used('Promotion')} to turn their knight in ${electorate.name} into a 15-year-old Baron.`,
        timestamp: logTime()
      });
      break;
    }

    case 'foreign_kings_daughter': {
      // Flip a Baron to a Couple (same space, same age), including the Emperor.
      if (targetData?.isEmperor === true) {
        const noble = data.emperorNoble;
        if (!noble || noble.player !== player) {
          throw new Error('The Emperor must be your own Baron.');
        }
        if (noble.side !== 'baron') throw new Error('Already a Couple.');
        noble.side = 'couple';
        data.log.push({
          round: data.round,
          phase: 'phase_4_actions',
          player,
          message: `${used("Foreign King's Daughter")}: their ${noble.age}-year-old Emperor married and became a Couple.`,
          timestamp: logTime()
        });
        break;
      }

      // Flip a Baron in an electorate (same space, same age).
      const electorateId = targetData?.electorate as ElectorateId;
      const electorate = data.electorates[electorateId];
      if (!electorate || electorate.isClosed) throw new Error('Invalid electorate.');

      if (targetData?.isElectorSlot === true) {
        const noble = electorate.elector;
        if (electorate.category !== 'secular' || !noble || noble.player !== player) {
          throw new Error('Foreign Princess can target only your Baron Elector in a secular electorate.');
        }
        if (noble.side !== 'baron') throw new Error('Already a Couple.');
        noble.side = 'couple';
        data.log.push({
          round: data.round,
          phase: 'phase_4_actions',
          player,
          message: `${used("Foreign King's Daughter")}: their ${noble.age}-year-old Elector of ${electorate.name} married and became a Couple.`,
          timestamp: logTime()
        });
        break;
      }

      const spaceIndex = Number(targetData?.spaceIndex);

      const piece = electorate.aristocratSpaces[spaceIndex];
      if (!piece || !('side' in piece) || (piece as Aristocrat).player !== player) {
        throw new Error('Space must contain your own Baron.');
      }
      const noble = piece as Aristocrat;
      if (noble.side !== 'baron') throw new Error('Already a Couple.');

      noble.side = 'couple';
      data.log.push({
        round: data.round,
        phase: 'phase_4_actions',
        player,
        message: `${used("Foreign King's Daughter")}: their ${noble.age}-year-old Baron in ${electorate.name} married and became a Couple.`,
        timestamp: logTime()
      });
      break;
    }

    case 'move': {
      // Move noble to another electorate
      const fromElectorateId = targetData?.fromElectorate as ElectorateId;
      const fromSpaceIndex = Number(targetData?.fromSpaceIndex);
      const toElectorateId = targetData?.toElectorate as ElectorateId;
      const toSpaceIndex = Number(targetData?.toSpaceIndex);

      const fromE = data.electorates[fromElectorateId];
      const toE = data.electorates[toElectorateId];
      if (!fromE || !toE || fromE.isClosed || toE.isClosed) throw new Error('Invalid electorate.');

      if (fromElectorateId === toElectorateId) {
        throw new Error('Must move to a different electorate.');
      }

      const noblePiece = fromE.aristocratSpaces[fromSpaceIndex];
      if (!noblePiece || !('side' in noblePiece) || noblePiece.player !== player) {
        throw new Error('Not your aristocrat.');
      }

      assertCanEnterSpace(data, toE, toSpaceIndex, noblePiece);
      // Logged after the action itself, which is what causes the push.
      const pushLog = pushOutKnightWithLog(data, toE, toSpaceIndex, player);

      fromE.aristocratSpaces[fromSpaceIndex] = null;
      toE.aristocratSpaces[toSpaceIndex] = noblePiece;

      data.log.push({
        round: data.round,
        phase: 'phase_4_actions',
        player,
        message: `${used('Move')} to move their ${describeNoble(noblePiece)} from ${fromE.name} to ${toE.name}.`,
        timestamp: logTime()
      });
      if (pushLog) data.log.push(pushLog);
      break;
    }

    case 'pope':
    case 'church_influence':
    case 'excommunication':
    case 'gray_eminence': {
      // Kept in player's play area until Phase V or VI
      const upcomingUse = cardId === 'gray_eminence'
        ? 'to place a Baron in Phase V'
        : 'for the Imperial Election in Phase VI';
      const cardDef = ACTION_CARDS[cardId];
      data.log.push({
        round: data.round,
        phase: 'phase_4_actions',
        player,
        message: `${name} took the ${cardDef.name} card ${upcomingUse}.`,
        timestamp: logTime()
      });
      break;
    }

    default:
      break;
  }
}

function executePrivilege(
  data: GameData,
  electorateId: ElectorateId,
  player: number,
  targetData?: Record<string, unknown>
): void {
  const pState = data.players[player];

  switch (electorateId) {
    case 'trier': {
      // Trier can replay Phase IV cards only when their supply is exhausted.
      const cardId = targetData?.cardId as ActionCardId;
      const exhaustedCards = TRIER_REPLAYABLE_CARDS.filter(id => data.cardSupply[id] <= 0);
      if (exhaustedCards.length === 0) {
        throw new Error('There are no exhausted Phase IV action cards available for Trier.');
      }
      if (!cardId || !TRIER_REPLAYABLE_CARDS.includes(cardId) || data.cardSupply[cardId] > 0) {
        throw new Error('Choose an exhausted action card that can be used during Phase IV.');
      }
      const cardDef = ACTION_CARDS[cardId];
      const cost = cardId === 'permit' && targetData?.side === 'couple' ? 5 : cardDef.cost;
      if (pState.thalers < cost) throw new Error('Not enough thalers.');
      if (cardId === 'promotion' && !hasPromotableKnight(data, player)) {
        throw new Error('Promotion requires one of your knights on an aristocrat space.');
      }
      pState.thalers -= cost;
      executeCardEffect(data, cardId, player, targetData, `Trier privilege, replaying the exhausted card for ${cost} ${cost === 1 ? 'thaler' : 'thalers'}`);
      pState.actionCardsUsedThisRound.push(cardId);
      break;
    }

    case 'koln': {
      // Free doctor action
      executeCardEffect(data, 'doctor', player, targetData, 'free, Köln privilege');
      break;
    }

    case 'rhein': {
      // Free Baron age 15 placement
      if (pState.baronsInSupply <= 0) throw new Error('No barons in supply.');
      const targetE = data.electorates[targetData?.electorate as ElectorateId];
      const spaceIndex = Number(targetData?.spaceIndex);
      if (!targetE || targetE.isClosed) throw new Error('Invalid electorate.');

      assertCanEnterSpace(data, targetE, spaceIndex, { player, side: 'baron' });
      // Logged after the action itself, which is what causes the push.
      const pushLog = pushOutKnightWithLog(data, targetE, spaceIndex, player);

      pState.baronsInSupply--;
      targetE.aristocratSpaces[spaceIndex] = {
        id: nextPieceId(data, `noble-${player}`),
        player,
        side: 'baron',
        age: 15
      };
      data.log.push({
        round: data.round,
        phase: 'phase_4_actions',
        player,
        message: `${data.players[player].name} used the Rhein privilege to place a free 15-year-old Baron in ${targetE.name}.`,
        timestamp: logTime()
      });
      if (pushLog) data.log.push(pushLog);
      break;
    }

    case 'brandenburg': {
      // Take Gray Eminence card
      data.cardSupply['gray_eminence'] = Math.max(0, (data.cardSupply['gray_eminence'] ?? 1) - 1);
      pState.actionCardsUsedThisRound.push('gray_eminence');
      data.log.push({
        round: data.round,
        phase: 'phase_4_actions',
        player,
        message: `${data.players[player].name} used the Brandenburg privilege to take the Gray Eminence card (places a Baron in Phase V).`,
        timestamp: logTime()
      });
      break;
    }

    default:
      throw new Error(`Electorate ${electorateId} does not have an action privilege in Phase IV.`);
  }
}

/** Pushes out the knight on this space, if any, and returns the log entry for it. */
function pushOutKnightWithLog(data: GameData, electorate: ElectorateState, spaceIndex: number, player: number): GameLogItem | null {
  const knight = pushOutKnight(data, electorate, spaceIndex);
  if (!knight) return null;
  return {
    round: data.round,
    phase: 'phase_4_actions',
    player,
    message: `${data.players[player].name} pushed ${knightOwner(data, knight.player, player)} knight in ${electorate.name} back to supply.`,
    timestamp: logTime()
  };
}

function hasPromotableKnight(data: GameData, player: number): boolean {
  return Object.values(data.electorates).some(electorate =>
    electorate.aristocratSpaces.some(piece => piece !== null && !('side' in piece) && piece.player === player)
  );
}

export function advanceToNextActionPlayer(data: GameData): void {
  const numPlayers = data.players.length;
  let next = (data.activePlayerIndex + 1) % numPlayers;

  // Find next non-passed, non-dropped player
  let checked = 0;
  while (checked < numPlayers) {
    if (!data.players[next].hasPassedActionPhase && !data.players[next].dropped) {
      data.activePlayerIndex = next;
      return;
    }
    next = (next + 1) % numPlayers;
    checked++;
  }

  // If everyone has passed, Phase IV is complete!
  data.phase = 'phase_5_new_electors';
}
