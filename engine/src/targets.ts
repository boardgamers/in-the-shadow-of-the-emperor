/**
 * Pure target resolution logic for board space selection.
 * Shared between the game engine (bot/AI) and the viewer.
 */

import { canEnterSpace } from './pushing.js';
import type { Aristocrat, ElectorateId, GameData, Knight } from './types.js';

export interface SpaceSelectionTarget {
  id: string; // Region ID e.g. 'trier-aristocrat-1'
  electorateId?: ElectorateId;
  spaceType?: 'elector' | 'privilege' | 'aristocrat' | 'city' | 'castle' | 'throne';
  spaceIndex?: number;
  label?: string;
}

export function getValidTargetsForMode(
  data: GameData,
  mode: string,
  viewerSeat?: number
): SpaceSelectionTarget[] {
  const result: SpaceSelectionTarget[] = [];
  const decisionPlayer = (mode.startsWith('elector_candidates_') && data.pendingDecision?.type === 'elector_choice')
    || (mode === 'dethroned_emperor' && data.pendingDecision?.type === 'dethroned_emperor_choice')
    ? data.pendingDecision.activePlayers[0]
    : undefined;
  const activeP = decisionPlayer ?? (viewerSeat !== undefined ? viewerSeat : data.activePlayerIndex);

  for (const [eId, electorate] of Object.entries(data.electorates) as [ElectorateId, GameData['electorates'][ElectorateId]][]) {
    if (electorate.isClosed) continue;

    if (mode === 'setup_elector' && data.players[activeP]?.id !== data.emperorPlayer && !electorate.elector) {
      result.push({ id: `${eId}-elector`, electorateId: eId, spaceType: 'elector', spaceIndex: 0 });
    }
    if (mode === 'setup_aristocrat') {
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece === null) {
          result.push({ id: `${eId}-aristocrat-${idx + 1}`, electorateId: eId, spaceType: 'aristocrat', spaceIndex: idx });
        }
      });
    }

    if (mode === 'gray_eminence_electorate' && !electorate.grayEminence) {
      result.push({ id: `${eId}-privilege`, electorateId: eId, spaceType: 'privilege' });
    }

    // 1. Destination Aristocrat Spaces (Permit, Son, Rhein, Move)
    // An aristocrat can only push away a knight if there is NO empty space in that electorate!
    if (mode === 'empty_aristocrat' || mode.startsWith('empty_aristocrat_except_')) {
      const excludedElectorate = mode.startsWith('empty_aristocrat_except_')
        ? mode.replace('empty_aristocrat_except_', '')
        : null;

      if (!excludedElectorate || eId !== excludedElectorate) {
        electorate.aristocratSpaces.forEach((_, idx) => {
          if (canEnterSpace(data, electorate, idx, { player: activeP, side: 'baron' })) {
            result.push({
              id: `${eId}-aristocrat-${idx + 1}`,
              electorateId: eId,
              spaceType: 'aristocrat',
              spaceIndex: idx
            });
          }
        });
      }
    }

    if (mode === 'dethroned_emperor') {
      electorate.aristocratSpaces.forEach((_, spaceIndex) => {
        if (canEnterSpace(data, electorate, spaceIndex, { player: activeP, side: 'baron' })) {
          result.push({
            id: `${eId}-aristocrat-${spaceIndex + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex
          });
        }
      });
    }

    // Specific electorate empty aristocrat
    if (mode.startsWith('empty_aristocrat_in_')) {
      const targetE = mode.replace('empty_aristocrat_in_', '');
      if (eId === targetE) {
        electorate.aristocratSpaces.forEach((piece, idx) => {
          if (piece === null) {
            result.push({
              id: `${eId}-aristocrat-${idx + 1}`,
              electorateId: eId,
              spaceType: 'aristocrat',
              spaceIndex: idx
            });
          }
        });
      }
    }

    // 2. Empty City Spaces (Ordinance, Emperor Action)
    if (mode === 'empty_city') {
      electorate.citySpaces.forEach((city, idx) => {
        if (city === null) {
          result.push({
            id: `${eId}-city-${idx + 1}`,
            electorateId: eId,
            spaceType: 'city',
            spaceIndex: idx
          });
        }
      });
    }

    // 3. Knight Placement Targets (Empty aristocrat or empty castle)
    if (mode === 'empty_knight_target') {
      electorate.aristocratSpaces.forEach((piece, idx) => {
        // Nothing is pushed during setup.
        if (piece === null || (data.phase !== 'manual_setup' && canEnterSpace(data, electorate, idx, { player: activeP }))) {
          result.push({
            id: `${eId}-aristocrat-${idx + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex: idx
          });
        }
      });
      electorate.castleSpaces.forEach((piece, idx) => {
        if (piece === null) {
          result.push({
            id: `${eId}-castle-${idx + 1}`,
            electorateId: eId,
            spaceType: 'castle',
            spaceIndex: idx
          });
        }
      });
    }

    // 3a. Source Knights (Knight card: Move)
    if (mode === 'own_knight') {
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece && !('side' in piece) && piece.player === activeP) {
          result.push({
            id: `${eId}-aristocrat-${idx + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex: idx
          });
        }
      });
      electorate.castleSpaces.forEach((piece, idx) => {
        if (piece?.player === activeP) {
          result.push({
            id: `${eId}-castle-${idx + 1}`,
            electorateId: eId,
            spaceType: 'castle',
            spaceIndex: idx
          });
        }
      });
    }

    // 4. Doctor Targets (Doctor card or Köln privilege):
    // Can target:
    // - Any opponent noble (any age, e.g. 15 -> 25)
    // - Own noble ONLY IF age > 15 (cannot heal own 15-year-old noble)
    if (mode === 'doctor' || mode === 'noble_any') {
      if (electorate.elector) {
        const isOwn15 = electorate.elector.player === activeP && electorate.elector.age <= 15;
        if (!isOwn15) {
          result.push({
            id: `${eId}-elector`,
            electorateId: eId,
            spaceType: 'elector'
          });
        }
      }
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece && 'side' in piece) {
          const noble = piece as Aristocrat;
          const isOwn15 = noble.player === activeP && noble.age <= 15;
          if (!isOwn15) {
            result.push({
              id: `${eId}-aristocrat-${idx + 1}`,
              electorateId: eId,
              spaceType: 'aristocrat',
              spaceIndex: idx
            });
          }
        }
      });
    }

    // 5. Own Nobles (Move, New Emperor)
    if (mode === 'own_noble' || mode === 'emperor_successor_noble') {
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece && 'side' in piece && (piece as Aristocrat).player === activeP) {
          result.push({
            id: `${eId}-aristocrat-${idx + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex: idx
          });
        }
      });
      if (electorate.grayEminence?.player === activeP) {
        result.push({ id: `${eId}-privilege`, electorateId: eId, spaceType: 'privilege' });
      }
    }

    // 6. Own Barons (Foreign King's Daughter), including the Emperor on the throne
    if (mode === 'own_baron') {
      if (electorate.category === 'secular' && electorate.elector?.player === activeP && electorate.elector.side === 'baron') {
        result.push({
          id: `${eId}-elector`,
          electorateId: eId,
          spaceType: 'elector'
        });
      }
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece && 'side' in piece && (piece as Aristocrat).player === activeP && (piece as Aristocrat).side === 'baron') {
          result.push({
            id: `${eId}-aristocrat-${idx + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex: idx
          });
        }
      });
    }

    // 7. Opponent Barons (Marriage proposal)
    if (mode === 'opponent_baron') {
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece && 'side' in piece && (piece as Aristocrat).player !== activeP && (piece as Aristocrat).side === 'baron') {
          result.push({
            id: `${eId}-aristocrat-${idx + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex: idx
          });
        }
      });
    }

    // 8. Own Knights on Aristocrat Space (Promotion)
    if (mode === 'own_knight_aristocrat') {
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece && !('side' in piece) && (piece as Knight).player === activeP) {
          result.push({
            id: `${eId}-aristocrat-${idx + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex: idx
          });
        }
      });
    }

    // 9. Existing Empire City (Emperor action move)
    if (mode === 'empire_city') {
      electorate.citySpaces.forEach((city, idx) => {
        if (city && city.player === 'empire') {
          result.push({
            id: `${eId}-city-${idx + 1}`,
            electorateId: eId,
            spaceType: 'city',
            spaceIndex: idx
          });
        }
      });
    }

    // 10. Elector candidates in electorate
    if (mode.startsWith('elector_candidates_')) {
      const targetE = mode.replace('elector_candidates_', '');
      if (eId === targetE) {
        electorate.aristocratSpaces.forEach((piece, idx) => {
          if (piece && 'side' in piece && (piece as Aristocrat).player === activeP
            && (electorate.category !== 'spiritual' || piece.side === 'baron')) {
            result.push({
              id: `${eId}-aristocrat-${idx + 1}`,
              electorateId: eId,
              spaceType: 'aristocrat',
              spaceIndex: idx
            });
          }
        });
        if (electorate.grayEminence?.player === activeP
          && (electorate.category !== 'spiritual' || electorate.grayEminence.side === 'baron')) {
          result.push({ id: `${eId}-privilege`, electorateId: eId, spaceType: 'privilege', spaceIndex: -1 });
        }
      }
    }
  }

  if (mode === 'own_baron' && data.emperorNoble?.player === activeP && data.emperorNoble.side === 'baron') {
    result.push({ id: 'throne', spaceType: 'throne' });
  }

  if ((mode === 'doctor' || mode === 'noble_any') && data.emperorNoble) {
    const emperorNoble = data.emperorNoble;
    const isOwn15 = emperorNoble.player === activeP && emperorNoble.age <= 15;
    if (!isOwn15) {
      result.push({ id: 'throne', spaceType: 'throne' });
    }
  }

  return result;
}
