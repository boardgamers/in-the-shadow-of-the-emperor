import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { rivalCanWin, rivalElectionForecast, choosePhase4Move, projectedVictoryPoints } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { ElectorateId, GameData } from '../../viewer/src/types.js';

/**
 * Electors are seated Barons with nothing else on the board, so each holder keeps their
 * seat in the forecast. Player 0 is the Emperor; player 2 is the bot considering the Rival card.
 */
function board(electors: Partial<Record<ElectorateId, number>>, vp: number[]): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-rival') as any;
  data.emperorPlayer = 0;
  data.rivalPlayer = null;
  vp.forEach((points, seat) => {
    data.players[seat].victoryPoints = points;
    data.players[seat].actionCardsInPlay = [];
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

describe('Bot: taking the Rival card only when it can win', () => {
  it('a leader does not challenge when the other voters will back the Emperor', () => {
    // Bot leads on VP (16); players 1 and 3 back the Emperor (10 VP): 1 + 1 + 1 against the bot's 2.
    const data = board({ bohemia: 2, saxony: 0, rhein: 1, mainz: 3 }, [10, 12, 16, 12]);
    expect(rivalElectionForecast(data, 2)).toEqual({ rival: 2, emperor: 3, undecided: 0 });
    expect(rivalCanWin(data, 2)).toBe(false);
  });

  it('a trailing bot challenges when the other voters will back it', () => {
    // Bot trails (8 VP): players 1 and 3 back the bot over the Emperor (14 VP): 2 + 1 + 1 against 1.
    const data = board({ bohemia: 2, saxony: 0, rhein: 1, mainz: 3 }, [14, 12, 8, 12]);
    expect(rivalElectionForecast(data, 2)).toEqual({ rival: 4, emperor: 1, undecided: 0 });
    expect(rivalCanWin(data, 2)).toBe(true);
  });

  it('a tied forecast is not enough: a tied vote goes to the Emperor', () => {
    const data = board({ saxony: 2, rhein: 0 }, [14, 12, 8, 12]);
    expect(rivalCanWin(data, 2)).toBe(false);
  });

  it('counts a held Pope card and its own Excommunication', () => {
    const data = board({ saxony: 2, rhein: 0 }, [14, 12, 8, 12]);
    data.players[2].actionCardsUsedThisRound = ['pope'];
    expect(rivalCanWin(data, 2)).toBe(true);

    const excommunicating = board({ saxony: 2, rhein: 0 }, [14, 12, 8, 12]);
    excommunicating.players[2].actionCardsUsedThisRound = ['excommunication'];
    expect(rivalElectionForecast(excommunicating, 2)).toEqual({ rival: 1, emperor: 0, undecided: 0 });
    expect(rivalCanWin(excommunicating, 2)).toBe(true);
  });

  it('passes instead of taking a Rival card it would lose with', () => {
    // Out of thalers, the free Rival card used to be taken every time; now the bot passes.
    const data = board({ bohemia: 2, saxony: 0, rhein: 1, mainz: 3 }, [10, 12, 16, 12]);
    data.phase = 'phase_4_actions';
    data.pendingDecision = null;
    data.activePlayerIndex = 2;
    data.players[2].thalers = 0;
    data.players[2].knightsInSupply = 0;
    for (const electorate of Object.values(data.electorates)) electorate.privilegeUsed = true;
    const moves = Array.from({ length: 30 }, () => choosePhase4Move(structuredClone(data), 2));
    expect(moves.every(move => move.type === 'pass_action_phase')).toBe(true);
  });

  it('counts the VP a new Elector seat brings in Phase V when judging who has fewer VP', () => {
    // As in a logged game: the bot (11 VP) trails Emperor (12 VP) now, so the other voters look like
    // its supporters. But Bohemia's seat is empty and the bot's Baron there will take it in Phase V
    // (+2 VP), putting it ahead at voting time: the others then back the Emperor.
    const data = board({ saxony: 1, rhein: 3, brandenburg: 0 }, [12, 10, 11, 10]);
    data.phase = 'phase_4_actions';
    data.electorates.bohemia.aristocratSpaces[0] = { id: 'bot-baron', player: 2, side: 'baron', age: 25 };

    expect(projectedVictoryPoints(data, 2)).toEqual([12, 10, 13, 10]);
    // Bot: Bohemia 2. Emperor: Brandenburg 1, plus Saxony and Rhein from voters who now back the Emperor.
    expect(rivalElectionForecast(data, 2)).toEqual({ rival: 2, emperor: 3, undecided: 0 });
    expect(rivalCanWin(data, 2)).toBe(false);

    // After Phase V the rewards are already in the VP, so nothing more is added.
    data.phase = 'phase_6_elect_emperor';
    expect(projectedVictoryPoints(data, 2)).toEqual([12, 10, 11, 10]);
  });
});
