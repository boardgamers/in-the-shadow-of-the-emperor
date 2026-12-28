import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { churchInfluenceBonus, projectedChurchInfluenceGain } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { GameData } from '../../viewer/src/types.js';

/** Clears every spiritual electorate, then sets up Trier. Players: 0 = bot, 1 = rival family. */
function trierGame(): GameData {
  const data: GameData = init(4, [], {}, 'test-church-influence') as any;
  for (const id of ['trier', 'koln', 'mainz'] as const) {
    const electorate = data.electorates[id];
    electorate.isClosed = false;
    electorate.elector = null;
    electorate.grayEminence = null;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
    electorate.citySpaces = electorate.citySpaces.map(() => null);
  }
  data.emperorPlayer = 3;
  return data;
}

describe('Bot: Church Influence looks at who will hold the seat after Phase V', () => {
  it('does not value the card for the current Elector when an opponent will take the seat', () => {
    const data = trierGame();
    const trier = data.electorates.trier;
    trier.elector = { id: 'e', player: 0, side: 'baron', age: 25 };          // bot: 1 PP
    trier.aristocratSpaces[0] = { id: 'a', player: 1, side: 'baron', age: 15 };  // opponent: 1 + 2 + 1 = 4 PP
    trier.aristocratSpaces[1] = { id: 'b', player: 1, side: 'couple', age: 15 };
    trier.castleSpaces[0] = { id: 'k', player: 1 };

    expect(projectedChurchInfluenceGain(data, trier, 0)).toBe(0);
    expect(projectedChurchInfluenceGain(data, trier, 1)).toBeGreaterThan(0);
    expect(churchInfluenceBonus(data, 0)).toBeLessThan(0);
  });

  it('values the card when the bot is the current Elector and keeps the lead', () => {
    const data = trierGame();
    const trier = data.electorates.trier;
    trier.elector = { id: 'e', player: 0, side: 'baron', age: 25 };
    trier.aristocratSpaces[0] = { id: 'a', player: 0, side: 'baron', age: 15 };
    trier.castleSpaces[0] = { id: 'k', player: 0 };

    // Elector + 1 aristocrat + 1 castle knight = 3 extra votes, as the engine counts them.
    expect(projectedChurchInfluenceGain(data, trier, 0)).toBe(3);
    expect(churchInfluenceBonus(data, 0)).toBe(30);
  });

  it('values the card when the bot will take a seat it does not hold yet', () => {
    const data = trierGame();
    const trier = data.electorates.trier;
    trier.elector = { id: 'e', player: 1, side: 'baron', age: 25 };            // opponent: 1 PP
    trier.aristocratSpaces[0] = { id: 'a', player: 0, side: 'baron', age: 15 };  // bot: 1 + 1 = 2 PP
    trier.castleSpaces[0] = { id: 'k', player: 0 };

    // The bot's Baron becomes Elector: 1 for the Elector + 1 castle knight.
    expect(projectedChurchInfluenceGain(data, trier, 0)).toBe(2);
  });

  it('does not value the card when the bot leads but has only Couples (archbishops must be unmarried)', () => {
    const data = trierGame();
    const trier = data.electorates.trier;
    trier.aristocratSpaces[0] = { id: 'c', player: 0, side: 'couple', age: 15 };
    expect(projectedChurchInfluenceGain(data, trier, 0)).toBe(0);
  });

  it('counts a tie as won only when the bot is the Emperor', () => {
    const data = trierGame();
    const trier = data.electorates.trier;
    trier.aristocratSpaces[0] = { id: 'a', player: 0, side: 'baron', age: 15 };
    trier.aristocratSpaces[1] = { id: 'b', player: 1, side: 'baron', age: 15 };
    expect(projectedChurchInfluenceGain(data, trier, 0)).toBe(0);
    data.emperorPlayer = 0;
    expect(projectedChurchInfluenceGain(data, trier, 0)).toBe(1);
  });

  it('values a 1 PP lead at half, since that lead is often lost before Phase V', () => {
    const data = trierGame();
    const trier = data.electorates.trier;
    trier.elector = { id: 'e', player: 0, side: 'baron', age: 25 };              // bot: 1 + 1 = 2 PP
    trier.castleSpaces[0] = { id: 'k', player: 0 };
    trier.aristocratSpaces[0] = { id: 'a', player: 1, side: 'baron', age: 15 };  // opponent: 1 PP

    expect(projectedChurchInfluenceGain(data, trier, 0)).toBe(2);
    expect(churchInfluenceBonus(data, 0)).toBe(10);
  });

  it('gives no bonus and no penalty for a tie the Emperor bot would break in its favour', () => {
    const data = trierGame();
    const trier = data.electorates.trier;
    trier.aristocratSpaces[0] = { id: 'a', player: 0, side: 'baron', age: 15 };
    trier.aristocratSpaces[1] = { id: 'b', player: 1, side: 'baron', age: 15 };
    data.emperorPlayer = 0;
    expect(churchInfluenceBonus(data, 0)).toBe(0);
  });
});
