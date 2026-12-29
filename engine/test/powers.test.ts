import { describe, expect, it } from 'vitest';
import { init } from '../src/index.js';
import { variablePowersEnabled } from '../src/powers.js';

describe('variable player powers option', () => {
  it('is off by default and on only when chosen', () => {
    expect(variablePowersEnabled(init(4, [], {}, 'powers'))).toBe(false);
    expect(variablePowersEnabled(init(4, [], { variablePlayerPowers: false }, 'powers'))).toBe(false);
    expect(variablePowersEnabled(init(4, [], { variablePlayerPowers: true }, 'powers'))).toBe(true);
  });

  it('does not change the game yet', () => {
    const { options: _off, initMeta: _metaOff, ...without } = init(4, [], { variablePlayerPowers: false }, 'powers');
    const { options: _on, initMeta: _metaOn, ...withPowers } = init(4, [], { variablePlayerPowers: true }, 'powers');
    expect(withPowers).toEqual(without);
  });
});
