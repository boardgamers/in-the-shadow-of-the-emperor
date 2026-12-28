import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { excommunicationValue } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { ElectorateId, GameData } from '../../viewer/src/types.js';

/**
 * Electors are set as seated Barons with no other pieces, so each holder keeps their seat
 * in the forecast. Player 0 is the Emperor (10 VP); the Rival is set per test.
 */
function board(electors: Partial<Record<ElectorateId, number>>, rival: number | null, vp = [10, 14, 12, 12]): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-excommunication-buy') as any;
  data.emperorPlayer = 0;
  data.rivalPlayer = rival;
  vp.forEach((points, seat) => {
    data.players[seat].victoryPoints = points;
    data.players[seat].actionCardsUsedThisRound = [];
  });
  for (const electorate of Object.values(data.electorates)) {
    electorate.isClosed = false;
    electorate.grayEminence = null;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
    electorate.citySpaces = electorate.citySpaces.map(() => null);
    const holder = electors[electorate.id];
    electorate.elector = holder === undefined ? null : { id: `e-${electorate.id}`, player: holder, side: 'baron', age: 25 };
  }
  return data;
}

describe('Bot: whether to take Excommunication', () => {
  it('is not offered when every secular seat will back the bot\'s own side', () => {
    // Player 2 backs the Emperor (10 VP < Rival 14 VP); the Emperor holds all secular seats.
    const data = board({ rhein: 0, saxony: 0, brandenburg: 0, bohemia: 0 }, 1);
    expect(excommunicationValue(data, 2)).toBeNull();
  });

  it('is not offered when there are no secular Electors at all', () => {
    expect(excommunicationValue(board({ trier: 1 }, 1), 2)).toBeNull();
  });

  it('is offered for a full vote against the bot\'s side in a close election', () => {
    // Emperor 1 vote (Saxony) vs Rival 1 vote (Rhein): silencing Rhein can decide it.
    expect(excommunicationValue(board({ saxony: 0, rhein: 1 }, 1), 2)).toBe(0);
  });

  it('is not offered when the election is lopsided', () => {
    // The Emperor's side has 4 votes against the Rival's 1: silencing Rhein changes nothing.
    expect(excommunicationValue(board({ saxony: 0, brandenburg: 0, bohemia: 0, rhein: 1 }, 1), 2)).toBeNull();
  });

  it('before the Rival is known, needs an opponent seat with 2 votes (Bohemia)', () => {
    expect(excommunicationValue(board({ saxony: 0, rhein: 1 }, null), 2)).toBeNull();
    expect(excommunicationValue(board({ saxony: 0, bohemia: 1 }, null), 2)).toBe(0);
  });

  it('is taken to protect the bot\'s own Bohemia Elector', () => {
    // Every other secular seat backs the bot's side, but the bot holds Bohemia itself.
    expect(excommunicationValue(board({ bohemia: 2, saxony: 0 }, 1), 2)).toBe(0);
  });
});
