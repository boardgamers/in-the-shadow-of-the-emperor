import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { expectedElectionVote } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { ElectorateId, GameData } from '../../viewer/src/types.js';

/**
 * Player 0 is the Emperor, player 1 the Rival, player 2 the voting bot, player 3 another voter.
 * Electors are given as electorate -> holder (Bohemia's Elector has 2 votes).
 */
function election(electors: Partial<Record<ElectorateId, number>>, vp: number[]): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-election-vote') as any;
  data.emperorPlayer = 0;
  data.rivalPlayer = 1;
  data.churchInfluenceElectorate = null;
  data.excommunicatedElectorate = null;
  vp.forEach((points, seat) => {
    data.players[seat].victoryPoints = points;
    data.players[seat].actionCardsInPlay = [];
    data.players[seat].actionCardsUsedThisRound = [];
  });
  for (const electorate of Object.values(data.electorates)) {
    electorate.isClosed = false;
    const holder = electors[electorate.id];
    electorate.elector = holder === undefined ? null : { id: `e-${electorate.id}`, player: holder, side: 'baron', age: 25 };
  }
  return data;
}

describe('Bot: Imperial Election vote', () => {
  it('backs the certain winner for the 1 VP, even when that is the stronger candidate', () => {
    // Emperor (14 VP) has 3 votes; Rival (10 VP) has 1; the bot's 1 vote cannot change that.
    const data = election({ bohemia: 0, saxony: 0, rhein: 1, mainz: 2 }, [14, 10, 12, 12]);
    expect(expectedElectionVote(data, 2)).toBe('emperor');
  });

  it('backs the candidate with fewer VP when its votes can swing the result', () => {
    // Emperor 2 votes vs Rival 2 votes: the bot's vote decides it, so it backs the Rival (fewer VP).
    const data = election({ saxony: 0, rhein: 0, brandenburg: 1, trier: 1, mainz: 2 }, [14, 10, 12, 12]);
    expect(expectedElectionVote(data, 2)).toBe('rival');
  });

  it('knows a tied vote goes to the Emperor', () => {
    // Emperor 2 votes vs Rival 1 + the bot's 1 = 2: the Emperor keeps the throne whatever the bot does.
    const data = election({ saxony: 0, rhein: 0, brandenburg: 1, mainz: 2 }, [14, 10, 12, 12]);
    expect(expectedElectionVote(data, 2)).toBe('emperor');
  });

  it('counts the other voters, assuming they back the candidate with fewer VP', () => {
    // Emperor 1 vote, Rival 1 vote, player 3 (2 votes in Bohemia) backs the Rival (fewer VP):
    // the Rival has 3 against at most 2, so the bot backs the Rival.
    const data = election({ saxony: 0, rhein: 1, bohemia: 3, mainz: 2 }, [14, 10, 12, 12]);
    expect(expectedElectionVote(data, 2)).toBe('rival');
    // Same seats, but now the Emperor has fewer VP: player 3 backs the Emperor, 3 against 1.
    data.players[0].victoryPoints = 8;
    expect(expectedElectionVote(data, 2)).toBe('emperor');
  });

  it('candidates always vote for themselves', () => {
    const data = election({ bohemia: 1, mainz: 2 }, [14, 10, 12, 12]);
    expect(expectedElectionVote(data, 0)).toBe('emperor');
    expect(expectedElectionVote(data, 1)).toBe('rival');
  });
});
