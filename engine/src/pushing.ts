/**
 * Pushing rules: the single place that decides which pieces may push others off
 * an aristocrat space, and which may be pushed. Castle spaces are never pushed.
 */

import type { Aristocrat, ElectorateState, GameData, Knight } from './types.js';

/** The piece entering a space. With a side it is an aristocrat, without one a knight. */
export type Mover = Pick<Knight, 'player'> & Partial<Pick<Aristocrat, 'side'>>;

/** Whether this piece may push others. Player powers that let knights push belong here. */
export function canPush(_data: GameData, piece: Mover): boolean {
  return 'side' in piece;
}

/** Whether this piece may be pushed, whoever pushes. Player powers that protect knights belong here. */
export function canBePushed(_data: GameData, piece: Aristocrat | Knight): boolean {
  return !('side' in piece);
}

/** Why the piece may not enter this aristocrat space, or null if it may. */
function entryError(data: GameData, electorate: ElectorateState, spaceIndex: number, mover: Mover): string | null {
  const occupant = electorate.aristocratSpaces[spaceIndex];
  if (occupant === undefined) return 'Invalid space.';
  if (occupant === null) return null;
  if (!canPush(data, mover)) return 'Destination aristocrat space is occupied.';
  // Being unpushable beats being able to push.
  if (!canBePushed(data, occupant)) {
    return 'side' in occupant ? 'Cannot push an aristocrat.' : 'This knight cannot be pushed.';
  }
  if (electorate.aristocratSpaces.some(space => space === null)) {
    return `${'side' in mover ? 'An aristocrat' : 'A knight'} can only push a knight if there is no empty space in the electorate.`;
  }
  return null;
}

/** An empty space, or in a full electorate one whose occupant the piece can push. */
export function canEnterSpace(data: GameData, electorate: ElectorateState, spaceIndex: number, mover: Mover): boolean {
  return entryError(data, electorate, spaceIndex, mover) === null;
}

/** Throws the reason when the piece may not enter this aristocrat space. */
export function assertCanEnterSpace(data: GameData, electorate: ElectorateState, spaceIndex: number, mover: Mover): void {
  const error = entryError(data, electorate, spaceIndex, mover);
  if (error) throw new Error(error);
}

/**
 * Empties the space, returning a knight there to its owner's supply. Returns that
 * knight, or null if the space was already empty. Check assertCanEnterSpace first.
 */
export function pushOutKnight(data: GameData, electorate: ElectorateState, spaceIndex: number): Knight | null {
  const knight = electorate.aristocratSpaces[spaceIndex];
  if (!knight) return null;
  if ('side' in knight) throw new Error('Cannot push an aristocrat.');
  data.players[knight.player].knightsInSupply++;
  electorate.aristocratSpaces[spaceIndex] = null;
  return knight;
}
