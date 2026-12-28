import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { chooseExcommunicationTarget } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { ElectorateId, GameData } from '../../viewer/src/types.js';

/**
 * Seats 0-3. Player 0 is the Emperor (10 VP), player 1 the Rival (14 VP), so a
 * player who is not a candidate backs the Emperor (fewer VP). Player 2 holds the
 * card. Electors are given as electorate -> holder.
 */
function election(electors: Partial<Record<ElectorateId, number>>, vp: number[] = [10, 14, 12, 12]): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-excommunication') as any;
  data.emperorPlayer = 0;
  data.rivalPlayer = 1;
  vp.forEach((points, seat) => { data.players[seat].victoryPoints = points; });
  for (const electorate of Object.values(data.electorates)) {
    electorate.isClosed = false;
    const holder = electors[electorate.id];
    electorate.elector = holder === undefined ? null : { id: `e-${electorate.id}`, player: holder, side: 'baron', age: 25 };
  }
  return data;
}

function targets(data: GameData, player: number, eligible: ElectorateId[], times = 60): Set<ElectorateId> {
  return new Set(Array.from({ length: times }, () => chooseExcommunicationTarget(data, player, eligible)));
}

describe('Bot: Excommunication targets the other side', () => {
  it('a voter who backs the Emperor never silences the Emperor\'s Bohemia Elector', () => {
    const data = election({ bohemia: 0, saxony: 1, rhein: 3 });
    // Player 2 backs the Emperor (10 VP < 14 VP); Saxony is the Rival's.
    expect(targets(data, 2, ['bohemia', 'saxony', 'rhein'])).toEqual(new Set(['saxony']));
  });

  it('silences another voter who will back the other candidate', () => {
    // Emperor 14 VP, Rival 10 VP: players who are not candidates back the Rival.
    // The Emperor holds the card; player 3 (Bohemia, 2 votes) and the Rival (Saxony) are both against it.
    const data = election({ bohemia: 3, saxony: 1 }, [14, 10, 12, 12]);
    expect(targets(data, 0, ['bohemia', 'saxony'])).toEqual(new Set(['bohemia']));
  });

  it('when every target backs its own side, costs its side the fewest votes', () => {
    // Player 2 backs the Emperor, and so does player 3. Bohemia (2 votes) vs Rhein (1 vote).
    const data = election({ bohemia: 0, rhein: 3 });
    expect(targets(data, 2, ['bohemia', 'rhein'])).toEqual(new Set(['rhein']));
  });

  it('the Rival leaves its supporters alone and silences the Emperor', () => {
    // Emperor 14 VP, Rival 10 VP: player 3 backs the Rival, so the Rival silences Brandenburg.
    const data = election({ brandenburg: 0, saxony: 3 }, [14, 10, 12, 12]);
    expect(targets(data, 1, ['brandenburg', 'saxony'])).toEqual(new Set(['brandenburg']));
  });
});

describe('Bot: Excommunication with empty seats and its own Elector (rulebook targets)', () => {
  it('prefers an empty seat to silencing its own side', () => {
    // Player 2 backs the Emperor; the only Elector (Bohemia) is the Emperor's.
    const data = election({ bohemia: 0 });
    expect(targets(data, 2, ['bohemia', 'rhein'])).toEqual(new Set(['rhein']));
  });

  it('still silences the other side rather than wasting the card', () => {
    const data = election({ saxony: 1, bohemia: 0 });
    expect(targets(data, 2, ['saxony', 'rhein'])).toEqual(new Set(['saxony']));
  });

  it("silences an ally before its own Elector, and its own only when forced", () => {
    const data = election({ bohemia: 0, rhein: 2 });
    expect(targets(data, 2, ['bohemia', 'rhein'])).toEqual(new Set(['bohemia']));
    expect(targets(data, 2, ['rhein'])).toEqual(new Set(['rhein']));
  });
});
