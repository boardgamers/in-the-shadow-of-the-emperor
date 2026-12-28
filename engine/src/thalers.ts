/**
 * Thaler limits: the single place that decides how many thalers a player may hold
 */

import type { PlayerState } from './types.js';

export const DEFAULT_THALER_CAP = 12;

/** The most thalers this player may hold. Player powers that change the cap belong here. */
export function thalerCap(_player: PlayerState): number {
  return DEFAULT_THALER_CAP;
}

/** Adds thalers up to the player's cap and returns how many were actually gained. */
export function gainThalers(player: PlayerState, amount: number): number {
  const before = player.thalers;
  player.thalers = Math.min(thalerCap(player), before + amount);
  return player.thalers - before;
}
