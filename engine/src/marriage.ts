/**
 * Marriage rules: the single place that decides which Barons a Daughter may be offered
 * to, and whether the offer can be declined
 */

import type { Aristocrat, GameData, Knight, PlayerState } from './types.js';

/**
 * Whether the proposing player may offer a Daughter to this piece: an opponent's Baron
 * that has not already declined another Daughter from the same birth.
 */
export function canOfferMarriage(data: GameData, proposingPlayer: number, piece: Aristocrat | Knight | null | undefined): piece is Aristocrat {
  return !!piece && 'side' in piece && piece.side === 'baron' && piece.player !== proposingPlayer
    && !data.players[piece.player]?.dropped && !data.declinedBarons?.includes(piece.id);
}

/**
 * Whether opponents may decline this player's marriage offers. If not, an offer is a
 * marriage at once. Player powers that force marriages belong here.
 */
export function canBeDeclined(_proposer: PlayerState): boolean {
  return true;
}
