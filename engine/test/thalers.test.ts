import { describe, expect, it } from 'vitest';
import { init } from '../src/index.js';
import { DEFAULT_THALER_CAP, gainThalers, thalerCap } from '../src/thalers.js';

describe('thaler cap', () => {
  it('defaults to 12 for every player', () => {
    const data = init(4, [], {}, 'thaler-cap');
    expect(data.players.map(thalerCap)).toEqual([12, 12, 12, 12]);
  });

  it('adds the full amount below the cap', () => {
    const player = init(4, [], {}, 'thaler-cap').players[0];
    player.thalers = 5;
    expect(gainThalers(player, 3)).toBe(3);
    expect(player.thalers).toBe(8);
  });

  it('stops at the cap and reports the actual gain', () => {
    const player = init(4, [], {}, 'thaler-cap').players[0];
    player.thalers = 10;
    expect(gainThalers(player, 6)).toBe(2);
    expect(player.thalers).toBe(DEFAULT_THALER_CAP);
    expect(gainThalers(player, 1)).toBe(0);
  });
});
