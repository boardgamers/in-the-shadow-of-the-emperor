import { describe, it, expect } from 'vitest';

(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ className: '', style: {} }),
  head: { appendChild: () => {} }
};

const { doctorTargetScore, choosePhase4Move } = await import('../../viewer/src/bot.js');
import { init } from '../src/index.js';
import type { ElectorateId, GameData, LifeStage } from '../../viewer/src/types.js';

/** Empty 4-player board, round 2. The bot is player 0; player 3 is the Emperor. */
function board(): GameData {
  const data: GameData = init(4, [], {}, 'test-bot-doctor-target') as any;
  for (const electorate of Object.values(data.electorates)) {
    electorate.isClosed = false;
    electorate.elector = null;
    electorate.grayEminence = null;
    electorate.privilegeUsed = true;
    electorate.aristocratSpaces = electorate.aristocratSpaces.map(() => null);
    electorate.castleSpaces = electorate.castleSpaces.map(() => null);
    electorate.citySpaces = electorate.citySpaces.map(() => null);
  }
  data.phase = 'phase_4_actions';
  data.pendingDecision = null;
  data.round = 2;
  data.emperorPlayer = 3;
  data.emperorNoble = { id: 'throne', player: 3, side: 'baron', age: 15 };
  data.rivalPlayer = 2;
  data.activePlayerIndex = 0;
  for (const player of data.players) {
    player.actionCardsInPlay = [];
    player.actionCardsUsedThisRound = [];
  }
  data.players[0].thalers = 1;
  data.players[0].knightsInSupply = 0;
  for (const cardId of Object.keys(data.cardSupply)) (data.cardSupply as any)[cardId] = 0;
  data.cardSupply.doctor = 3;
  return data;
}

const noble = (player: number, age: LifeStage, side: 'baron' | 'couple' = 'baron') =>
  ({ id: `n-${player}-${age}-${Math.random()}`, player, side, age });
const space = (electorate: ElectorateId, spaceIndex: number) => ({ electorate, spaceIndex, isElectorSlot: false, isEmperor: false });
const elector = (electorate: ElectorateId) => ({ electorate, spaceIndex: 0, isElectorSlot: true, isEmperor: false });
const throne = { isElectorSlot: false, isEmperor: true };
const score = (data: GameData, target: Record<string, unknown>) => doctorTargetScore(data, 0, target);

describe('Bot: Doctor target scoring', () => {
  it('ranks kill now > age to 45 > age a younger enemy', () => {
    const data = board();
    // Player 1 keeps the lead in Saxony either way, so no seat changes.
    data.electorates.saxony.aristocratSpaces.splice(0, 4, noble(1, 45), noble(1, 35), noble(1, 25), noble(1, 15));
    const scores = [0, 1, 2, 3].map(index => score(data, space('saxony', index)));
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(new Set(scores).size).toBe(4);
  });

  it('a kill that flips a Phase V seat beats a plain kill, even of an Elector', () => {
    const data = board();
    data.electorates.rhein.aristocratSpaces[0] = noble(1, 45, 'couple');
    data.electorates.rhein.aristocratSpaces[1] = noble(0, 15);
    data.electorates.saxony.elector = noble(1, 45);
    data.electorates.saxony.aristocratSpaces[0] = noble(1, 15, 'couple');
    data.electorates.saxony.aristocratSpaces[1] = noble(1, 15, 'couple');
    expect(score(data, space('rhein', 0))).toBeGreaterThan(score(data, elector('saxony')));
  });

  it('saves its own 45-year-old Emperor ahead of ageing an enemy, behind a kill', () => {
    const data = board();
    data.emperorPlayer = 0;
    data.emperorNoble = noble(0, 45);
    data.electorates.saxony.aristocratSpaces.splice(0, 3, noble(1, 45), noble(1, 35), noble(1, 15));
    expect(score(data, throne)).toBeGreaterThan(score(data, space('saxony', 1)));
    expect(score(data, throne)).toBeLessThan(score(data, space('saxony', 0)));
  });

  it('does not save its own 45-year-old Elector, unless the seat would go to an opponent', () => {
    const data = board();
    data.electorates.saxony.elector = noble(0, 45);
    expect(score(data, elector('saxony'))).toBe(0);
    // The Elector and a knight hold off player 1; without the Elector, player 1 takes the seat.
    data.electorates.saxony.castleSpaces[0] = { id: 'k', player: 0 };
    data.electorates.saxony.aristocratSpaces[0] = noble(1, 15, 'couple');
    data.electorates.saxony.aristocratSpaces[1] = noble(0, 15);
    data.electorates.saxony.castleSpaces[0] = null;
    expect(score(data, elector('saxony'))).toBeGreaterThanOrEqual(400);
  });

  it('the card, the Köln privilege and a Trier replay all use the score', () => {
    const setup = () => {
      const data = board();
      data.electorates.saxony.aristocratSpaces.splice(0, 3, noble(1, 45), noble(1, 35), noble(1, 15));
      return data;
    };
    const picks = (data: GameData) => {
      const moves = Array.from({ length: 30 }, () => choosePhase4Move(structuredClone(data), 0) as any);
      const doctors = moves.filter(m => m.targetData && (m.cardId ?? m.targetData.cardId ?? 'doctor') === 'doctor');
      expect(doctors.length).toBeGreaterThan(0);
      return new Set(doctors.map(m => `${m.type} ${m.targetData.electorate} ${m.targetData.spaceIndex}`));
    };
    expect(picks(setup())).toEqual(new Set(['buy_action_card saxony 0']));

    for (const id of ['koln', 'trier'] as const) {
      const data = setup();
      data.cardSupply.doctor = 0;
      data.electorates[id].elector = noble(0, 15);
      data.electorates[id].privilegeUsed = false;
      expect(picks(data)).toEqual(new Set(['use_privilege saxony 0']));
    }
  });
});
