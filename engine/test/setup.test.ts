import { describe, it, expect } from 'vitest';
import { init, scores, ended, round, currentPlayer } from '../src/index.js';

describe('Game Initialization & Setup', () => {
  it('initializes a 4-player game correctly', () => {
    const data = init(4, [], {}, 'test-seed-4p');

    expect(data.players.length).toBe(4);
    expect(data.round).toBe(1);
    expect(ended(data)).toBe(false);
    expect(round(data)).toBe(1);

    // Starting scores should be 0
    expect(scores(data)).toEqual([0, 0, 0, 0]);

    // All 7 electorates should be open in 4-player game
    const openElectorates = Object.values(data.electorates).filter(e => !e.isClosed);
    expect(openElectorates.length).toBe(7);

    // Emperor noble should be on the throne
    expect(data.emperorNoble).not.toBeNull();
    expect(data.emperorPlayer).toBe(data.activePlayerIndex);
    expect(data.emperorNoble?.player).toBe(data.emperorPlayer);

    // Each player has starting money of 7 thalers
    for (const p of data.players) {
      expect(p.thalers).toBe(7);
    }

    // Round 1 begins with Phase IV: Actions
    expect(data.phase).toBe('phase_4_actions');
  });

  it('initializes a 2-player game with 2 closed electorates', () => {
    const data = init(2, [], {}, 'test-seed-2p');

    expect(data.players.length).toBe(2);
    
    // In 2-player game: 1 spiritual and 1 secular closed
    const closedElectorates = Object.values(data.electorates).filter(e => e.isClosed);
    expect(closedElectorates.length).toBe(2);

    const spiritualClosed = closedElectorates.filter(e => e.category === 'spiritual');
    const secularClosed = closedElectorates.filter(e => e.category === 'secular');
    expect(spiritualClosed.length).toBe(1);
    expect(secularClosed.length).toBe(1);
  });
});
