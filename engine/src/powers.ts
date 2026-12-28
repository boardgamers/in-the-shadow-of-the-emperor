/**
 * Variable player powers: an optional module chosen at setup. No powers exist yet,
 * so for now this only reports whether the game was created with them enabled.
 */

import type { GameData } from './types.js';

/** Whether this game was created with the `variablePlayerPowers` option. Off unless explicitly true. */
export function variablePowersEnabled(data: Pick<GameData, 'options'>): boolean {
  return data.options?.variablePlayerPowers === true;
}
