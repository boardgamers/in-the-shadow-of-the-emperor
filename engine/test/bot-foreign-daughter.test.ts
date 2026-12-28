import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { choosePhase4Move } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { GameData, LifeStage } from '../../viewer/src/types.js';

const noble = (player: number, side: 'baron' | 'couple' = 'baron', age: LifeStage = 15) =>
  ({ id: `n-${Math.random()}`, player, side, age });

/** Player 0 can only buy Foreign King's Daughter (or pass); player 3 is the Emperor. */
function moves(place: (data: GameData) => void): any[] {
  const data: GameData = init(4, [], {}, 'test-bot-fkd') as any;
  for (const electorate of Object.values(data.electorates)) {
    electorate.isClosed = false;
    electorate.elector = null;
    electorate.grayEminence = null;
    electorate.privilegeUsed = true;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
    electorate.citySpaces = electorate.citySpaces.map(() => null);
  }
  data.phase = 'phase_4_actions';
  data.pendingDecision = null;
  data.emperorPlayer = 3;
  data.emperorNoble = noble(3);
  data.rivalPlayer = 2;
  data.activePlayerIndex = 0;
  data.players[0].thalers = 2;
  data.players[0].knightsInSupply = 0;
  for (const cardId of Object.keys(data.cardSupply)) (data.cardSupply as any)[cardId] = 0;
  data.cardSupply.foreign_kings_daughter = 1;
  place(data);
  return Array.from({ length: 20 }, () => choosePhase4Move(structuredClone(data), 0));
}
const allPass = (list: any[]) => list.every(move => move.type === 'pass_action_phase');

describe("Bot: Foreign King's Daughter only when it improves a seat", () => {
  it('buys it when the extra power point wins a tied seat', () => {
    const list = moves(data => {
      data.electorates.saxony.aristocratSpaces[0] = noble(0);
      data.electorates.saxony.aristocratSpaces[1] = noble(1);
      data.electorates.rhein.aristocratSpaces[0] = noble(0); // already winning: no use
    });
    expect(list.every(move => move.cardId === 'foreign_kings_daughter' && move.targetData.electorate === 'saxony')).toBe(true);
  });

  it('can marry its own Elector to break a tie', () => {
    const list = moves(data => {
      data.electorates.saxony.elector = noble(0);
      data.electorates.saxony.aristocratSpaces[0] = noble(1);
    });
    expect(list.every(move => move.cardId === 'foreign_kings_daughter' && move.targetData.isElectorSlot === true)).toBe(true);
  });

  it('does not buy it when no seat changes, even for its Emperor', () => {
    expect(allPass(moves(data => { data.electorates.rhein.aristocratSpaces[0] = noble(0); }))).toBe(true);
    expect(allPass(moves(data => { data.emperorPlayer = 0; data.emperorNoble = noble(0); }))).toBe(true);
  });

  it('does not marry off its only future archbishop', () => {
    expect(allPass(moves(data => { data.electorates.trier.aristocratSpaces[0] = noble(0); }))).toBe(true);
  });
});
