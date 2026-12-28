import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { isSensibleKnightPush, scoreMoveCandidate } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { GameData } from '../../viewer/src/types.js';

/** Empty board; player 3 is Emperor. Saxony's aristocrat spaces get the given pieces. */
function board(saxony: (GameData['electorates']['saxony']['aristocratSpaces'][number])[]): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-knight-push') as any;
  for (const electorate of Object.values(data.electorates)) {
    electorate.isClosed = false;
    electorate.elector = null;
    electorate.grayEminence = null;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
    electorate.citySpaces = electorate.citySpaces.map(() => null);
  }
  data.emperorPlayer = 3;
  const spaces = data.electorates.saxony.aristocratSpaces;
  saxony.forEach((piece, i) => { spaces[i] = piece; });
  return data;
}

const baron = (player: number, id: string) => ({ id, player, side: 'baron' as const, age: 25 });
const knight = (player: number, id: string) => ({ id, player });

describe('Bot: which knight an aristocrat pushes', () => {
  it('pushes an opponent knight rather than its own', () => {
    const data = board([knight(0, 'own'), knight(1, 'opp'), baron(2, 'b2'), baron(2, 'b3'), baron(1, 'b4')]);
    const spaces = data.electorates.saxony.aristocratSpaces;
    const ownIndex = spaces.findIndex(p => p?.id === 'own');
    const oppIndex = spaces.findIndex(p => p?.id === 'opp');
    expect(spaces.every(p => p !== null)).toBe(true);
    expect(isSensibleKnightPush(data, 0, 'saxony', oppIndex, 'baron')).toBe(true);
    expect(isSensibleKnightPush(data, 0, 'saxony', ownIndex, 'baron')).toBe(false);
  });

  it('pushes its own knight for a Baron when that makes it eligible for the seat', () => {
    // Bot: 3 knights (3 PP, the lead, but no aristocrat, so it cannot take the seat). Opponents: 1 Baron each.
    const data = board([knight(0, 'k1'), knight(0, 'k2'), baron(1, 'b'), baron(2, 'b2'), knight(0, 'k3')]);
    expect(data.electorates.saxony.aristocratSpaces.every(p => p !== null)).toBe(true);
    expect(isSensibleKnightPush(data, 0, 'saxony', 0, 'baron')).toBe(true);
  });

  it('does not push its own knight when it would not change the result', () => {
    // Bot already leads with a Baron and a knight; swapping the knight for a Baron changes nothing.
    const data = board([baron(0, 'b0'), knight(0, 'k'), baron(1, 'b1'), baron(2, 'b2'), knight(0, 'k2')]);
    expect(data.electorates.saxony.aristocratSpaces.every(p => p !== null)).toBe(true);
    expect(isSensibleKnightPush(data, 0, 'saxony', 1, 'baron')).toBe(false);
  });

  it('Move scoring counts the bot losing its own pushed knight', () => {
    // The bot moves a Couple out of Bohemia, where it trails badly, into full Saxony.
    // Pushing its own knight leaves it tied 2-2; pushing an opponent's knight (with the
    // bot's knight on a castle instead) leaves it leading 3-2.
    const own = board([knight(0, 'k'), baron(1, 'b1'), baron(1, 'b2'), baron(2, 'b3'), baron(2, 'b4')]);
    const opp = board([knight(2, 'k'), baron(1, 'b1'), baron(1, 'b2'), baron(2, 'b3'), baron(2, 'b4')]);
    opp.electorates.saxony.castleSpaces[0] = knight(0, 'castle');
    for (const data of [own, opp]) {
      const bohemia = data.electorates.bohemia.aristocratSpaces;
      bohemia[0] = { id: 'mover', player: 0, side: 'couple', age: 25 };
      for (let i = 1; i <= 4; i++) bohemia[i] = baron(1, `bo${i}`);
    }
    expect(scoreMoveCandidate(own, 0, 'bohemia', 0, 'saxony', 0)).toBeLessThan(scoreMoveCandidate(opp, 0, 'bohemia', 0, 'saxony', 0));
  });
});
