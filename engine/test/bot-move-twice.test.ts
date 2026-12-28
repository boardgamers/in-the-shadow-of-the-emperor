import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { choosePhase4Move, movedThisRound } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { GameData, Move } from '../../viewer/src/types.js';

const baron = (player: number, id: string) => ({ id, player, side: 'baron' as const, age: 15 as const });

/**
 * Phase IV, player 0 to act with 1 thaler; only the Move card is in supply.
 * Rhein: bot 3 Barons vs 1 (a comfortable lead, a Baron to spare).
 * Saxony: bot 1 Baron vs opponent 1 Baron (a tie the spare Baron would break).
 */
function moveTurn(): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-move-twice') as any;
  ['Ruby', 'Gold', 'Sapphire', 'Emerald'].forEach((name, seat) => { data.players[seat].name = name; });
  for (const electorate of Object.values(data.electorates)) {
    electorate.isClosed = false;
    electorate.elector = null;
    electorate.grayEminence = null;
    electorate.privilegeUsed = false;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
    electorate.citySpaces = electorate.citySpaces.map(() => null);
  }
  for (const cardId of Object.keys(data.cardSupply) as (keyof typeof data.cardSupply)[]) data.cardSupply[cardId] = 0;
  data.cardSupply.move = 2;
  data.round = 5;
  data.phase = 'phase_4_actions';
  data.pendingDecision = null;
  data.emperorPlayer = 3;
  data.rivalPlayer = null;
  data.activePlayerIndex = 0;
  data.players[0].thalers = 1;
  data.players[0].knightsInSupply = 0;
  const rhein = data.electorates.rhein.aristocratSpaces;
  rhein[0] = baron(0, 'r1'); rhein[1] = baron(0, 'r2'); rhein[2] = baron(0, 'r3'); rhein[3] = baron(1, 'r4');
  const saxony = data.electorates.saxony.aristocratSpaces;
  saxony[0] = baron(0, 's1'); saxony[1] = baron(2, 's2');
  return data;
}

const isMoveFrom = (move: Move, electorate: string) =>
  move.type === 'buy_action_card' && move.cardId === 'move' && move.targetData?.fromElectorate === electorate;

describe('Bot: the Move card never moves the same aristocrat twice in a round', () => {
  it('moves a spare Baron out of Rhein when nothing was moved yet', () => {
    const data = moveTurn();
    const moves = Array.from({ length: 40 }, () => choosePhase4Move(structuredClone(data), 0));
    expect(moves.some(move => isMoveFrom(move, 'rhein'))).toBe(true);
  });

  it('leaves alone the Baron it moved into Rhein earlier this round', () => {
    const data = moveTurn();
    // Only one 15-year-old Baron in Rhein is "the moved one", but pieces have no visible
    // identity, so every identical Baron there counts as moved.
    data.log.push({
      round: 5,
      phase: 'phase_4_actions',
      player: 0,
      message: 'Ruby used Move to move their 15-year-old Baron from Archdiocese of Köln to County Palatine of Rhein.',
      timestamp: 0
    });
    expect(movedThisRound(data, 0)).toEqual([{ electorate: 'rhein', noble: '15-year-old Baron' }]);
    const moves = Array.from({ length: 40 }, () => choosePhase4Move(structuredClone(data), 0));
    expect(moves.some(move => isMoveFrom(move, 'rhein'))).toBe(false);
  });

  it('reads moves made through the Trier privilege too, and ignores earlier rounds', () => {
    const data = moveTurn();
    data.log.push(
      { round: 5, phase: 'phase_4_actions', player: 0, timestamp: 0,
        message: 'Ruby used Move (Trier privilege, replaying the exhausted card for 1 thaler) to move their 25-year-old Couple from Duchy of Saxony to Kingdom of Bohemia.' },
      { round: 4, phase: 'phase_4_actions', player: 0, timestamp: 0,
        message: 'Ruby used Move to move their 15-year-old Baron from Archdiocese of Köln to County Palatine of Rhein.' }
    );
    expect(movedThisRound(data, 0)).toEqual([{ electorate: 'bohemia', noble: '25-year-old Couple' }]);
  });
});
