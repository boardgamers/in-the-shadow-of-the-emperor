import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { forecastElectorate, seatOutcomeValue } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { GameData } from '../../viewer/src/types.js';

const baron = (player: number, id: string) => ({ id, player, side: 'baron' as const, age: 25 as const });

/** Saxony: bot (0) 2 Barons vs player 1's 1 Baron. Player 3 is the Emperor, absent from Saxony. */
function board(): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-ge-forecast') as any;
  for (const electorate of Object.values(data.electorates)) {
    electorate.isClosed = false;
    electorate.elector = null;
    electorate.grayEminence = null;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
    electorate.citySpaces = electorate.citySpaces.map(() => null);
  }
  for (const player of data.players) player.actionCardsUsedThisRound = [];
  data.emperorPlayer = 3;
  const saxony = data.electorates.saxony.aristocratSpaces;
  saxony[0] = baron(0, 'b1'); saxony[1] = baron(0, 'b2'); saxony[2] = baron(1, 'o1');
  return data;
}

describe('Bot: forecasts count an opponent\'s held Gray Eminence card', () => {
  it('a 1 PP lead over the card\'s holder is only a tie', () => {
    const data = board();
    expect(seatOutcomeValue(data, data.electorates.saxony, 0)).toBe(1);

    data.players[1].actionCardsUsedThisRound = ['gray_eminence'];
    // 2-2 tie, decided by the Emperor (player 3): uncertain, +0.25 for the bot.
    expect(seatOutcomeValue(data, data.electorates.saxony, 0)).toBe(0.25);
  });

  it('ignores the card when its holder has no Baron left to place', () => {
    const data = board();
    data.players[1].actionCardsUsedThisRound = ['gray_eminence'];
    data.players[1].baronsInSupply = 0;
    expect(seatOutcomeValue(data, data.electorates.saxony, 0)).toBe(1);
  });

  it('leaves out the bot\'s own card and electorates that already have a Gray Eminence Baron', () => {
    const data = board();
    data.players[0].actionCardsUsedThisRound = ['gray_eminence'];
    expect(forecastElectorate(data, data.electorates.saxony, 0)).toBe(data.electorates.saxony);

    data.players[0].actionCardsUsedThisRound = [];
    data.players[1].actionCardsUsedThisRound = ['gray_eminence'];
    data.electorates.saxony.grayEminence = { id: 'placed', player: 2, side: 'baron', age: 45 };
    expect(forecastElectorate(data, data.electorates.saxony, 0)).toBe(data.electorates.saxony);
  });

  it('the forecast Baron can take the seat, even in a spiritual electorate', () => {
    // Trier: player 1 has only a Couple (cannot be archbishop), bot nothing. With the card,
    // player 1's 45-year-old Baron is eligible and leads 3-0: an opponent seat.
    const data = board();
    data.electorates.trier.aristocratSpaces[0] = { id: 'c', player: 1, side: 'couple', age: 25 };
    expect(seatOutcomeValue(data, data.electorates.trier, 0)).toBe(0);
    data.players[1].actionCardsUsedThisRound = ['gray_eminence'];
    expect(seatOutcomeValue(data, data.electorates.trier, 0)).toBe(-0.5);
  });
});
