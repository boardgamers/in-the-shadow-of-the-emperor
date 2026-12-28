import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { choosePhase4Move } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { GameData, Move } from '../../viewer/src/types.js';

/** Phase IV with player 0 to act, rich, and holding the Rhein and Brandenburg Elector seats. */
function actionTurn(): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-gray-eminence') as any;
  data.phase = 'phase_4_actions';
  data.pendingDecision = null;
  data.activePlayerIndex = 0;
  const bot = data.players[0];
  bot.thalers = 12;
  // No knights anywhere, so these tests are only about how the bot uses its Barons.
  bot.knightsInSupply = 0;
  for (const electorate of Object.values(data.electorates)) {
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(piece => (piece && !('side' in piece) && piece.player === 0 ? null : piece));
    electorate.castleSpaces = electorate.castleSpaces.map(piece => (piece?.player === 0 ? null : piece));
  }
  for (const id of ['rhein', 'brandenburg'] as const) {
    data.electorates[id].isClosed = false;
    data.electorates[id].privilegeUsed = false;
    data.electorates[id].elector = { id: `e-${id}`, player: 0, side: 'baron', age: 25 };
  }
  return data;
}

/** Moves that take a Baron from the supply. */
function usesBaron(move: Move): boolean {
  if (move.type === 'buy_action_card') return move.cardId === 'permit' || move.cardId === 'promotion';
  if (move.type === 'use_privilege') {
    return move.electorate === 'rhein' || move.targetData?.cardId === 'permit' || move.targetData?.cardId === 'promotion';
  }
  return false;
}

function sampleMoves(data: GameData, times = 300): Move[] {
  return Array.from({ length: times }, () => choosePhase4Move(structuredClone(data), 0));
}

describe('Bot: Gray Eminence keeps its last Baron in supply', () => {
  it('does not spend its last Baron while holding Gray Eminence', () => {
    const data = actionTurn();
    data.players[0].baronsInSupply = 1;
    data.players[0].actionCardsUsedThisRound = ['gray_eminence'];
    expect(sampleMoves(data).filter(usesBaron)).toEqual([]);
  });

  it('still spends Barons above the one it keeps', () => {
    const data = actionTurn();
    data.players[0].baronsInSupply = 3;
    data.players[0].actionCardsUsedThisRound = ['gray_eminence'];
    expect(sampleMoves(data).some(usesBaron)).toBe(true);
  });

  it('does not take Gray Eminence with no Barons in supply', () => {
    const data = actionTurn();
    data.players[0].baronsInSupply = 0;
    const takesGray = sampleMoves(data).filter(move => move.type === 'use_privilege' && move.electorate === 'brandenburg');
    expect(takesGray).toEqual([]);
  });
});
