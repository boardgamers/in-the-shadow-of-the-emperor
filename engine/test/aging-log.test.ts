import { describe, it, expect } from 'vitest';
import { init } from '../src/index.js';
import { executeAgingPhase } from '../src/phases/aging.js';
import type { GameData } from '../src/types.js';

describe('Aging log groups identical losses', () => {
  it('says "2 Barons in X" instead of repeating the same phrase', () => {
    const data = init(4, [], {}, 'test-aging-log') as GameData;
    ['Ruby', 'Gold', 'Sapphire', 'Emerald'].forEach((name, seat) => { data.players[seat].name = name; });
    for (const electorate of Object.values(data.electorates)) {
      electorate.elector = null;
      electorate.grayEminence = null;
      electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    }
    data.emperorPlayer = 3;
    data.emperorNoble = { id: 'throne', player: 3, side: 'baron', age: 15 };
    const brandenburg = data.electorates.brandenburg.aristocratSpaces;
    brandenburg[0] = { id: 'b1', player: 0, side: 'baron', age: 45 };
    brandenburg[1] = { id: 'b2', player: 0, side: 'baron', age: 45 };
    data.electorates.rhein.aristocratSpaces[0] = { id: 'c1', player: 0, side: 'couple', age: 45 };
    data.electorates.saxony.elector = { id: 'e1', player: 0, side: 'couple', age: 45 };

    executeAgingPhase(data);

    const lost = data.log.map(entry => entry.message).filter(message => message.startsWith('Ruby lost'));
    expect(lost).toEqual([
      'Ruby lost a Couple in County Palatine of Rhein, the Elector of Duchy of Saxony (Couple) and 2 Barons in Marquessate of Brandenburg.']
    );
  });
});
