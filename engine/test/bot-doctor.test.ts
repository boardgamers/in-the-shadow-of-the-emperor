import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { doctorHasEffectBeforeEnd, choosePhase4Move } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { GameData, LifeStage } from '../../viewer/src/types.js';

/** Saxony holds one aristocrat of the given owner and age; everything else is empty. */
function board(round: number, owner: number, age: LifeStage): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-doctor') as any;
  for (const electorate of Object.values(data.electorates)) {
    electorate.isClosed = false;
    electorate.elector = null;
    electorate.grayEminence = null;
    electorate.privilegeUsed = true;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
    electorate.citySpaces = electorate.citySpaces.map(() => null);
  }
  data.electorates.saxony.aristocratSpaces[0] = { id: 'target', player: owner, side: 'couple', age };
  data.round = round;
  return data;
}

const saxony0 = { electorateId: 'saxony' as const, spaceType: 'aristocrat' as const, spaceIndex: 0, id: 'saxony-aristocrat-1' };
const effect = (round: number, owner: number, age: LifeStage) => doctorHasEffectBeforeEnd(board(round, owner, age), 0, saxony0);

describe('Bot: Doctor only where it matters before the game ends', () => {
  it('on an opponent: a 45-year-old always dies now', () => {
    for (const round of [1, 3, 5]) expect(effect(round, 1, 45)).toBe(true);
  });

  it('on an opponent: needs the earlier death to fall within the game', () => {
    expect(effect(1, 1, 15)).toBe(true);   // 25 now: dies at round 4's Aging instead of round 5's
    expect(effect(3, 1, 25)).toBe(true);   // 35 now: dies at round 5's Aging
    expect(effect(3, 1, 15)).toBe(false);  // 25 now: would die in round 6, after the end
    expect(effect(4, 1, 35)).toBe(true);   // 45 now: dies at round 5's Aging
    expect(effect(4, 1, 25)).toBe(false);  // the logged case: 35 survives to the end
    expect(effect(4, 1, 15)).toBe(false);
    expect(effect(5, 1, 35)).toBe(false);  // round 5: only an immediate kill counts
  });

  it('on its own piece: only if it would otherwise die before the end', () => {
    expect(effect(3, 0, 35)).toBe(true);   // would die at round 5's Aging; now survives
    expect(effect(4, 0, 35)).toBe(false);  // would die in round 6 anyway
    expect(effect(4, 0, 45)).toBe(true);   // would die at round 5's Aging
    expect(effect(5, 0, 45)).toBe(false);
  });

  it('the bot does not spend a Doctor on a target with no effect', () => {
    // Round 4, the only Doctor target is an opponent's 15-year-old: the bot passes instead.
    const data = board(4, 1, 15);
    data.phase = 'phase_4_actions';
    data.pendingDecision = null;
    data.emperorPlayer = 3;
    data.emperorNoble = { id: 'throne', player: 3, side: 'baron', age: 15 }; // too young to be worth a Doctor
    data.rivalPlayer = 2; // no Rival card to take
    data.activePlayerIndex = 0;
    data.players[0].thalers = 1;
    data.players[0].knightsInSupply = 0;
    for (const cardId of Object.keys(data.cardSupply) as (keyof typeof data.cardSupply)[]) data.cardSupply[cardId] = 0;
    data.cardSupply.doctor = 3;
    const moves = Array.from({ length: 30 }, () => choosePhase4Move(structuredClone(data), 0));
    expect(moves.every(move => move.type === 'pass_action_phase')).toBe(true);

    // Make it a 35-year-old and the Doctor is worth it.
    data.electorates.saxony.aristocratSpaces[0] = { id: 'target', player: 1, side: 'couple', age: 35 };
    const useful = Array.from({ length: 30 }, () => choosePhase4Move(structuredClone(data), 0));
    expect(useful.some(move => move.type === 'buy_action_card' && move.cardId === 'doctor')).toBe(true);
  });
});
