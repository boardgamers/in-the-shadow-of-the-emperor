import { beforeEach, describe, expect, it, vi } from 'vitest';
import { basicIncome } from '../src/income.js';
import { init } from '../src/index.js';
import { executeIncomePhase } from '../src/phases/income.js';
import type { GameData } from '../src/types.js';

// No power changes the basic income yet, so one test raises it for player 0.
vi.mock('../src/income.js', async importOriginal => {
  const original = await importOriginal<typeof import('../src/income.js')>();
  return { ...original, basicIncome: vi.fn(original.basicIncome) };
});

/** Nobody has cities or Electors, so income is the basic amount only. */
function bare(thalers = 0): GameData {
  const data = init(3, [], {}, 'income');
  for (const electorate of Object.values(data.electorates)) {
    electorate.elector = null;
    electorate.citySpaces.fill(null);
  }
  for (const player of data.players) player.thalers = thalers;
  return data;
}

describe('basic income', () => {
  beforeEach(() => {
    vi.mocked(basicIncome).mockReset().mockReturnValue(6);
  });

  it('defaults to 6 for every player', async () => {
    const original = await vi.importActual<typeof import('../src/income.js')>('../src/income.js');
    expect(bare().players.map(original.basicIncome)).toEqual([6, 6, 6]);
  });

  it('can differ per player, and the log shows the actual amount', () => {
    vi.mocked(basicIncome).mockImplementation(player => (player.id === 0 ? 8 : 6));
    const data = bare();
    data.electorates.trier.citySpaces[0] = { id: 'c', player: 0 };
    executeIncomePhase(data);
    expect(data.players.map(player => player.thalers)).toEqual([9, 6, 6]);
    expect(data.log.some(entry => entry.player === 0 && entry.message.includes('8 basic'))).toBe(true);
  });

  it('still stops at the thaler cap', () => {
    vi.mocked(basicIncome).mockReturnValue(8);
    const data = bare(10);
    executeIncomePhase(data);
    expect(data.players[0].thalers).toBe(12);
  });
});
