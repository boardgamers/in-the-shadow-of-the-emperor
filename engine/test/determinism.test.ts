import { describe, it, expect } from 'vitest';
import { init, move, currentPlayer, ended } from '../src/index.js';
import type { GameData } from '../src/types.js';

function emperorCityMove(data: GameData): any {
  const open = Object.values(data.electorates).filter(e => !e.isClosed);
  const empty = open.flatMap(e => e.citySpaces.map((c, i) => ({ electorate: e.id, spaceIndex: i, c }))).filter(x => x.c === null);
  if (data.pendingDecision?.data?.action === 'place_empire_city') {
    return { type: 'emperor_place_city', electorate: empty[0].electorate, spaceIndex: empty[0].spaceIndex };
  }
  const from = open.flatMap(e => e.citySpaces.map((c, i) => ({ electorate: e.id, spaceIndex: i, c }))).find(x => x.c?.player === 'empire')!;
  const to = empty.find(x => x.electorate !== from.electorate)!;
  return {
    type: 'emperor_move_city',
    from: { electorate: from.electorate, spaceIndex: from.spaceIndex },
    to: { electorate: to.electorate, spaceIndex: to.spaceIndex }
  };
}

/** Plays a whole game by always passing, ballots for the Emperor, and first options elsewhere. */
function playPassingGame(seed: string, now?: number): GameData {
  const context = now === undefined ? undefined : { now };
  let data = init(4, [], {}, seed, undefined, context);
  for (let step = 0; step < 500 && !ended(data); step++) {
    const active = currentPlayer(data);
    const player = Array.isArray(active) ? active[0] : active!;
    const decision = data.pendingDecision;
    const eId = decision?.data?.electorate as any;
    if (decision?.type === 'secret_vote') data = move(data, { type: 'cast_vote', vote: 'emperor' }, player, context);
    else if (decision?.type === 'tie_break') data = move(data, { type: 'tie_break_elector', electorate: eId, chosenPlayer: (decision.data?.tiedPlayers as number[])[0] }, player, context);
    else if (decision?.type === 'elector_choice') data = move(data, { type: 'select_elector', electorate: eId, spaceIndex: (decision.data?.eligibleNobles as number[])[0] }, player, context);
    else if (decision?.type === 'marriage_offer') data = move(data, { type: 'send_to_convent' }, player, context);
    else if (decision?.type === 'emperor_city_choice') data = move(data, emperorCityMove(data), player, context);
    else if (decision?.type === 'emperor_succession_choice') {
      const space = (decision.data?.eligibleSpaces as { electorate: any; spaceIndex?: number; grayEminence?: boolean }[])[0];
      data = move(data, { type: 'select_emperor_successor', electorate: space.electorate, spaceIndex: space.spaceIndex, grayEminence: space.grayEminence }, player, context);
    }
    else if (data.phase === 'phase_4_actions') data = move(data, { type: 'pass_action_phase' }, player, context);
    else throw new Error(`Unhandled decision ${decision?.type} in ${data.phase}`);
  }
  return data;
}

describe('Determinism', () => {
  it('produces identical states for identical inputs', () => {
    const a = playPassingGame('determinism-seed');
    const b = playPassingGame('determinism-seed');
    expect(ended(a)).toBe(true);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('stamps log entries with the host time from the context, not the wall clock', () => {
    const data = playPassingGame('determinism-seed', 1_700_000_000_000);
    expect(data.log.every(entry => entry.timestamp === 1_700_000_000_000)).toBe(true);
    const withoutContext = playPassingGame('determinism-seed');
    expect(withoutContext.log.every(entry => entry.timestamp === 0)).toBe(true);
  });
});
