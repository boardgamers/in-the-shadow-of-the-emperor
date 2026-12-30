/**
 * Basic income: the single place that decides what a player earns in Phase I before cities and privileges
 */

import type { PlayerState } from './types.js';

export const DEFAULT_BASIC_INCOME = 6;

/** Thalers this player earns each round before cities and privileges. Player powers that change it belong here. */
export function basicIncome(_player: PlayerState): number {
  return DEFAULT_BASIC_INCOME;
}
