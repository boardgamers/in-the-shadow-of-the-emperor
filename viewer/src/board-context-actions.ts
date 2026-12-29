import { canEnterSpace } from '../../engine/src/pushing.js';
import type {
  ActionCardId,
  Aristocrat,
  ElectorateId,
  GameData,
  Move,
  RegionData
} from './types.js';
import type { BoardTarget } from './board.js';
import { getCardUIData, getElectorateShortName } from './constants.js';
import { t } from './i18n.js';

export type ContextActionTone = 'blue' | 'pink' | 'neutral' | 'privilege';

export interface BoardContextFollowUp {
  prompt: string;
  mode: string;
  excludeElectorate?: ElectorateId;
  excludeRegionId?: string;
  buildMove: (selected: BoardTarget) => Move;
}

export interface BoardContextAction {
  id: string;
  icon: string;
  label: string;
  badge?: string;
  costLabel: string;
  tone: ContextActionTone;
  move?: Move;
  followUp?: BoardContextFollowUp;
}

function hasUnusedPrivilege(data: GameData, player: number, eId: ElectorateId): boolean {
  const e = data.electorates[eId];
  return Boolean(e && !e.isClosed && e.elector?.player === player && !e.privilegeUsed);
}

function canUseCard(
  data: GameData,
  player: number,
  cardId: ActionCardId,
  cost: number
): { ok: boolean; viaTrier: boolean } {
  const p = data.players[player];
  if (!p || p.thalers < cost) return { ok: false, viaTrier: false };
  if ((data.cardSupply[cardId] ?? 0) > 0) return { ok: true, viaTrier: false };
  if (hasUnusedPrivilege(data, player, 'trier')) return { ok: true, viaTrier: true };
  return { ok: false, viaTrier: false };
}

function buildCardMove(
  cardId: ActionCardId,
  viaTrier: boolean,
  targetData?: Record<string, unknown>
): Move {
  if (viaTrier) {
    return {
      type: 'use_privilege',
      electorate: 'trier',
      targetData: { ...targetData, cardId }
    };
  }
  return {
    type: 'buy_action_card',
    cardId,
    targetData
  };
}

function cardLabel(cardId: ActionCardId, viaTrier: boolean, suffix?: string): string {
  const base = getCardUIData(cardId).name;
  const full = suffix ? `${base} · ${suffix}` : base;
  return viaTrier ? `⚡ ${getElectorateShortName('trier')}: ${full}` : full;
}

function countOwnKnights(
  data: GameData,
  player: number,
  exclude?: { electorate: ElectorateId; spaceType: 'aristocrat' | 'castle'; spaceIndex: number }
): number {
  let count = 0;
  for (const e of Object.values(data.electorates)) {
    if (e.isClosed) continue;
    e.aristocratSpaces.forEach((piece, idx) => {
      if (
        piece &&
        !('side' in piece) &&
        piece.player === player &&
        !(exclude && exclude.electorate === e.id && exclude.spaceType === 'aristocrat' && exclude.spaceIndex === idx)
      ) {
        count += 1;
      }
    });
    e.castleSpaces.forEach((k, idx) => {
      if (
        k?.player === player &&
        !(exclude && exclude.electorate === e.id && exclude.spaceType === 'castle' && exclude.spaceIndex === idx)
      ) {
        count += 1;
      }
    });
  }
  return count;
}

function hasOwnNobleInOtherElectorate(data: GameData, player: number, targetElectorate: ElectorateId): boolean {
  for (const e of Object.values(data.electorates)) {
    if (e.isClosed || e.id === targetElectorate) continue;
    if (e.aristocratSpaces.some((piece) => piece !== null && 'side' in piece && piece.player === player)) {
      return true;
    }
  }
  return false;
}

function addDoctorActions(
  actions: BoardContextAction[],
  data: GameData,
  player: number,
  noble: Aristocrat,
  targetData: Record<string, unknown>
): void {
  const isOwn = noble.player === player;
  if (isOwn && noble.age <= 15) return;

  const badge = isOwn
    ? t('board.menu.rejuvenate')
    : noble.age === 45
      ? `☠ ${t('board.menu.eliminates')}`
      : t('board.menu.ageOpponent');

  if (hasUnusedPrivilege(data, player, 'koln')) {
    actions.push({
      id: 'priv-koln-doctor',
      icon: '⚡',
      label: `${getElectorateShortName('koln')} · ${getCardUIData('doctor').name}`,
      badge,
      costLabel: t('board.menu.free'),
      tone: 'privilege',
      move: {
        type: 'use_privilege',
        electorate: 'koln',
        targetData
      }
    });
  }

  const doc = canUseCard(data, player, 'doctor', 1);
  if (doc.ok) {
    actions.push({
      id: 'card-doctor',
      icon: '🩺',
      label: cardLabel('doctor', doc.viaTrier),
      badge,
      costLabel: '$1',
      tone: doc.viaTrier ? 'privilege' : 'blue',
      move: buildCardMove('doctor', doc.viaTrier, targetData)
    });
  }
}

function addForeignPrincessAction(
  actions: BoardContextAction[],
  data: GameData,
  player: number,
  noble: Aristocrat,
  targetData: Record<string, unknown>
): void {
  if (noble.player !== player || noble.side !== 'baron') return;
  const fkd = canUseCard(data, player, 'foreign_kings_daughter', 2);
  if (!fkd.ok) return;
  actions.push({
    id: 'card-foreign-princess',
    icon: '💍',
    label: cardLabel('foreign_kings_daughter', fkd.viaTrier),
    badge: `→ ${t('common.couple')}`,
    costLabel: '$2',
    tone: fkd.viaTrier ? 'privilege' : 'pink',
    move: buildCardMove('foreign_kings_daughter', fkd.viaTrier, targetData)
  });
}

/**
 * Returns legal Phase IV board actions targeting `region` for `player`.
 * Empty list means the space has no direct actions (fall back to normal tooltip).
 */
export function getContextActionsForRegion(
  data: GameData,
  region: RegionData,
  player: number
): BoardContextAction[] {
  if (data.phase !== 'phase_4_actions' || data.pendingDecision) return [];
  const p = data.players[player];
  if (!p || p.hasPassedActionPhase || p.dropped || data.activePlayerIndex !== player) return [];

  const actions: BoardContextAction[] = [];

  // Imperial Throne
  if (region.id === 'throne') {
    const noble = data.emperorNoble;
    if (!noble) return [];
    const targetData = { isEmperor: true, isElectorSlot: false };
    addDoctorActions(actions, data, player, noble, targetData);
    addForeignPrincessAction(actions, data, player, noble, targetData);
    return actions;
  }

  if (region.type === 'emperor action' || region.id.endsWith('-privilege')) {
    return [];
  }

  const parts = region.id.split('-');
  const eId = parts[0] as ElectorateId;
  const electorate = data.electorates[eId];
  if (!electorate || electorate.isClosed) return [];

  // Elector slot
  if (region.id.endsWith('-elector')) {
    const noble = electorate.elector;
    if (!noble) return [];
    const targetData = { electorate: eId, isElectorSlot: true, isEmperor: false };
    addDoctorActions(actions, data, player, noble, targetData);
    if (electorate.category === 'secular') {
      addForeignPrincessAction(actions, data, player, noble, targetData);
    }
    return actions;
  }

  // City space
  if (region.id.includes('-city-')) {
    const idx = parseInt(parts[2], 10) - 1;
    if (electorate.citySpaces[idx] !== null) return [];
    const ord = canUseCard(data, player, 'ordinance', 4);
    if (ord.ok && p.citiesInSupply > 0) {
      const nextCityNum = 3 - p.citiesInSupply + 1;
      const vpGain = nextCityNum === 3 ? 2 : 1;
      actions.push({
        id: 'card-ordinance',
        icon: '🏰',
        label: cardLabel('ordinance', ord.viaTrier),
        badge: `+${vpGain} ${t('common.vpShort')}`,
        costLabel: '$4',
        tone: ord.viaTrier ? 'privilege' : 'pink',
        move: buildCardMove('ordinance', ord.viaTrier, { electorate: eId, spaceIndex: idx })
      });
    }
    return actions;
  }

  // Castle space
  if (region.id.includes('-castle-')) {
    const idx = parseInt(parts[2], 10) - 1;
    const occupant = electorate.castleSpaces[idx];
    if (occupant === null) {
      if (p.thalers >= 1 && p.knightsInSupply > 0) {
        actions.push({
          id: 'knight-add-castle',
          icon: '⚔️',
          label: `${getCardUIData('knight').name} · ${t('common.add')}`,
          costLabel: '$1',
          tone: 'neutral',
          move: {
            type: 'place_or_move_knight',
            to: { electorate: eId, spaceType: 'castle', spaceIndex: idx }
          }
        });
      }
      if (p.thalers >= 1 && countOwnKnights(data, player) > 0) {
        actions.push({
          id: 'knight-move-into-castle',
          icon: '⚔️',
          label: `${getCardUIData('knight').name} · ${t('board.menu.moveHere')}`,
          costLabel: '$1',
          tone: 'neutral',
          followUp: {
            prompt: t('actions.prompt.knightMoveFrom'),
            mode: 'own_knight',
            buildMove: (fromData) => ({
              type: 'place_or_move_knight',
              from: {
                electorate: fromData.electorate as ElectorateId,
                spaceType: fromData.spaceType as 'aristocrat' | 'castle',
                spaceIndex: fromData.spaceIndex as number
              },
              to: { electorate: eId, spaceType: 'castle', spaceIndex: idx }
            })
          }
        });
      }
    } else if (occupant.player === player && p.thalers >= 1) {
      actions.push({
        id: 'knight-move-from-castle',
        icon: '⚔️',
        label: `${getCardUIData('knight').name} · ${t('common.move')}`,
        costLabel: '$1',
        tone: 'neutral',
        followUp: {
          prompt: t('actions.prompt.knightMoveTo'),
          mode: 'empty_knight_target',
          buildMove: (toData) => ({
            type: 'place_or_move_knight',
            from: { electorate: eId, spaceType: 'castle', spaceIndex: idx },
            to: {
              electorate: toData.electorate as ElectorateId,
              spaceType: toData.spaceType as 'aristocrat' | 'castle',
              spaceIndex: toData.spaceIndex as number
            }
          })
        }
      });
    }
    return actions;
  }

  // Aristocrat space
  if (region.id.includes('-aristocrat-')) {
    const idx = parseInt(parts[2], 10) - 1;
    const piece = electorate.aristocratSpaces[idx];

    // Occupied by an Aristocrat
    if (piece && 'side' in piece) {
      const noble = piece as Aristocrat;
      const targetData = { electorate: eId, spaceIndex: idx, isElectorSlot: false, isEmperor: false };
      addDoctorActions(actions, data, player, noble, targetData);
      addForeignPrincessAction(actions, data, player, noble, targetData);

      if (noble.player === player) {
        const mv = canUseCard(data, player, 'move', 1);
        if (mv.ok) {
          actions.push({
            id: 'card-move-from',
            icon: '🧭',
            label: cardLabel('move', mv.viaTrier),
            costLabel: '$1',
            tone: mv.viaTrier ? 'privilege' : 'blue',
            followUp: {
              prompt: t('actions.prompt.moveTo'),
              mode: `empty_aristocrat_except_${eId}`,
              buildMove: (toData) =>
                buildCardMove('move', mv.viaTrier, {
                  fromElectorate: eId,
                  fromSpaceIndex: idx,
                  toElectorate: toData.electorate,
                  toSpaceIndex: toData.spaceIndex
                })
            }
          });
        }
      }
      return actions;
    }

    // Occupied by own Knight -> Promotion + Move this knight
    if (piece && !('side' in piece) && piece.player === player) {
      const promo = canUseCard(data, player, 'promotion', 2);
      if (promo.ok && p.baronsInSupply > 0) {
        actions.push({
          id: 'card-promotion',
          icon: '👤',
          label: cardLabel('promotion', promo.viaTrier),
          badge: `→ ${t('common.baron')}`,
          costLabel: '$2',
          tone: promo.viaTrier ? 'privilege' : 'pink',
          move: buildCardMove('promotion', promo.viaTrier, { electorate: eId, spaceIndex: idx })
        });
      }
      if (p.thalers >= 1) {
        actions.push({
          id: 'knight-move-from-aristocrat',
          icon: '⚔️',
          label: `${getCardUIData('knight').name} · ${t('common.move')}`,
          costLabel: '$1',
          tone: 'neutral',
          followUp: {
            prompt: t('actions.prompt.knightMoveTo'),
            mode: 'empty_knight_target',
            buildMove: (toData) => ({
              type: 'place_or_move_knight',
              from: { electorate: eId, spaceType: 'aristocrat', spaceIndex: idx },
              to: {
                electorate: toData.electorate as ElectorateId,
                spaceType: toData.spaceType as 'aristocrat' | 'castle',
                spaceIndex: toData.spaceIndex as number
              }
            })
          }
        });
      }
    }

    // Empty space OR pushable knight (canEnterSpace handles the full-electorate push rule!)
    const enterableForNoble = canEnterSpace(data, electorate, idx, { player, side: 'baron' });
    const enterableForKnight = canEnterSpace(data, electorate, idx, { player });

    if (enterableForNoble && hasUnusedPrivilege(data, player, 'rhein') && p.baronsInSupply > 0) {
      actions.push({
        id: 'priv-rhein-baron',
        icon: '⚡',
        label: `${getElectorateShortName('rhein')} · ${t('common.baron')}`,
        costLabel: t('board.menu.free'),
        tone: 'privilege',
        move: {
          type: 'use_privilege',
          electorate: 'rhein',
          targetData: { electorate: eId, spaceIndex: idx }
        }
      });
    }

    if (enterableForKnight && p.thalers >= 1 && p.knightsInSupply > 0) {
      actions.push({
        id: 'knight-add-aristocrat',
        icon: '⚔️',
        label: `${getCardUIData('knight').name} · ${t('common.add')}`,
        costLabel: '$1',
        tone: 'neutral',
        move: {
          type: 'place_or_move_knight',
          to: { electorate: eId, spaceType: 'aristocrat', spaceIndex: idx }
        }
      });
    }

    if (
      enterableForKnight &&
      p.thalers >= 1 &&
      countOwnKnights(data, player, { electorate: eId, spaceType: 'aristocrat', spaceIndex: idx }) > 0
    ) {
      actions.push({
        id: 'knight-move-here',
        icon: '⚔️',
        label: `${getCardUIData('knight').name} · ${t('board.menu.moveHere')}`,
        costLabel: '$1',
        tone: 'neutral',
        followUp: {
          prompt: t('actions.prompt.knightMoveFrom'),
          mode: 'own_knight',
          excludeRegionId: region.id,
          buildMove: (fromData) => ({
            type: 'place_or_move_knight',
            from: {
              electorate: fromData.electorate as ElectorateId,
              spaceType: fromData.spaceType as 'aristocrat' | 'castle',
              spaceIndex: fromData.spaceIndex as number
            },
            to: { electorate: eId, spaceType: 'aristocrat', spaceIndex: idx }
          })
        }
      });
    }

    if (enterableForNoble && p.baronsInSupply > 0) {
      const permitBaron = canUseCard(data, player, 'permit', 3);
      if (permitBaron.ok) {
        actions.push({
          id: 'card-permit-baron',
          icon: '👤',
          label: cardLabel('permit', permitBaron.viaTrier, t('common.baron')),
          costLabel: '$3',
          tone: permitBaron.viaTrier ? 'privilege' : 'pink',
          move: buildCardMove('permit', permitBaron.viaTrier, {
            electorate: eId,
            spaceIndex: idx,
            side: 'baron'
          })
        });
      }
      const permitCouple = canUseCard(data, player, 'permit', 5);
      if (permitCouple.ok) {
        actions.push({
          id: 'card-permit-couple',
          icon: '👥',
          label: cardLabel('permit', permitCouple.viaTrier, t('common.couple')),
          costLabel: '$5',
          tone: permitCouple.viaTrier ? 'privilege' : 'pink',
          move: buildCardMove('permit', permitCouple.viaTrier, {
            electorate: eId,
            spaceIndex: idx,
            side: 'couple'
          })
        });
      }
    }

    if (enterableForNoble && hasOwnNobleInOtherElectorate(data, player, eId)) {
      const mv = canUseCard(data, player, 'move', 1);
      if (mv.ok) {
        actions.push({
          id: 'card-move-here',
          icon: '🧭',
          label: cardLabel('move', mv.viaTrier, t('board.menu.moveHere')),
          costLabel: '$1',
          tone: mv.viaTrier ? 'privilege' : 'blue',
          followUp: {
            prompt: t('actions.prompt.moveFrom'),
            mode: 'own_noble',
            excludeElectorate: eId,
            buildMove: (fromData) =>
              buildCardMove('move', mv.viaTrier, {
                fromElectorate: fromData.electorate,
                fromSpaceIndex: fromData.spaceIndex,
                toElectorate: eId,
                toSpaceIndex: idx
              })
          }
        });
      }
    }

    return actions;
  }

  return [];
}
