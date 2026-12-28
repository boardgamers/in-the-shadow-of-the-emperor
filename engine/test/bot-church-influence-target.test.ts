import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { chooseChurchInfluenceTarget } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { ElectorateId, GameData } from '../../viewer/src/types.js';

/**
 * Phase VI. Player 0 is the Emperor (14 VP), player 1 the Rival and card holder (10 VP);
 * player 2 (12 VP) backs the candidate with fewer VP, the Rival.
 */
function election(electors: Partial<Record<ElectorateId, number>>): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-ci-target') as any;
  data.emperorPlayer = 0;
  data.rivalPlayer = 1;
  data.churchInfluenceElectorate = null;
  data.excommunicatedElectorate = null;
  [14, 10, 12, 12].forEach((vp, seat) => {
    data.players[seat].victoryPoints = vp;
    data.players[seat].actionCardsInPlay = [];
    data.players[seat].actionCardsUsedThisRound = [];
  });
  for (const electorate of Object.values(data.electorates)) {
    electorate.isClosed = false;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    const holder = electors[electorate.id];
    electorate.elector = holder === undefined ? null : { id: `e-${electorate.id}`, player: holder, side: 'baron', age: 25 };
  }
  return data;
}

describe('Bot: Church Influence never boosts the opposing candidate when it can avoid it', () => {
  it('without its own seat, the Rival boosts a supporter, not the Emperor', () => {
    // As in a logged game: the Emperor holds Mainz, the Rival's supporter holds Trier.
    const data = election({ mainz: 0, trier: 2 });
    expect(chooseChurchInfluenceTarget(data, 1, ['mainz', 'trier'])).toBe('trier');
  });

  it('still prefers its own seat', () => {
    const data = election({ mainz: 1, trier: 2 });
    expect(chooseChurchInfluenceTarget(data, 1, ['mainz', 'trier'])).toBe('mainz');
  });

  it('prefers an empty seat to the other side', () => {
    const data = election({ mainz: 0 });
    expect(chooseChurchInfluenceTarget(data, 1, ['mainz', 'trier'])).toBe('trier');
  });

  it('a voter does not boost the candidate it is voting against', () => {
    // Player 2 backs the Rival (fewer VP). Seats: the Emperor's Mainz and player 3's Köln.
    const data = election({ mainz: 0, koln: 3 });
    expect(chooseChurchInfluenceTarget(data, 2, ['mainz', 'koln'])).toBe('koln');
  });
});
