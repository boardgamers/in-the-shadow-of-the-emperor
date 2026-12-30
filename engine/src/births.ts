/**
 * Birth size: the single place that decides how many children a player has in Phase III
 */

import type { PlayerState } from './types.js';

export type ChildGender = 'son' | 'daughter';

export const DEFAULT_CHILDREN_PER_BIRTH = 1;

/**
 * How many children a player's birth of this gender brings. Players with no descendants
 * still have none. Player powers that change the number, for one gender or both, belong here.
 */
export function childrenPerBirth(_player: PlayerState, _gender: ChildGender): number {
  return DEFAULT_CHILDREN_PER_BIRTH;
}
