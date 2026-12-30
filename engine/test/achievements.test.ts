import { describe, it, expect } from 'vitest';
import { achievementManifestSchema, achievementResultsSchema } from '@boardgamers/protocol/achievements';
import {
  achievementDefinitions,
  achievements,
  currentPlayer,
  dropPlayer,
  ended,
  init,
  move,
  moveAI,
  replay,
  round,
  type GameData
} from '../src/index.js';
import { executeEmperorElection } from '../src/phases/emperor-election.js';
import { executeEndOfRound } from '../src/phases/end-of-round.js';
import type { ElectorateId, PlayerFeats } from '../src/types.js';

function playBots(players: number, seed: string): GameData {
  let data = init(players, [], {}, seed);
  for (let i = 0; i < 2000 && !ended(data); i++) {
    const active = currentPlayer(data)!;
    data = moveAI(data, Array.isArray(active) ? active[0] : active);
  }
  expect(ended(data)).toBe(true);
  return data;
}

/** A finished game in which nobody earned anything: seat 0 started as Emperor and won. */
function finishedGame(players = 3): GameData {
  const data = init(players, [], {}, 'achievements');
  data.phase = 'game_ended';
  data.round = 5;
  data.pendingDecision = null;
  data.emperorPlayer = 1;
  data.players.forEach(p => { p.victoryPoints = 10 - 2 * p.id; p.thalers = 0; });
  data.feats!.forEach((f, seat) => { f.startedAsEmperor = f.wasEmperor = seat === 0; });
  return data;
}

const earned = (data: GameData, seat: number) => achievements(data).find(r => r.seat === seat)!.earned;

function seatElectors(data: GameData, seats: Partial<Record<ElectorateId, number>>): void {
  for (const e of Object.values(data.electorates)) {
    const player = seats[e.id];
    e.elector = player === undefined ? null : { id: `e-${e.id}`, player, side: 'baron', age: 25 };
  }
}

describe('achievement definitions and results', () => {
  it('match the BGS schemas and mention the player count', () => {
    const manifest = achievementDefinitions();
    expect(achievementManifestSchema.parse(manifest)).toEqual(manifest);
    expect(manifest.achievements).toHaveLength(25);
    for (const a of manifest.achievements) expect(a.description).toMatch(/ \((3|4|3–4) players\)$/);
  });

  it('award nothing by default', () => {
    expect(achievements(finishedGame()).map(r => r.earned)).toEqual([[], [], []]);
  });

  const cases: [string, Partial<PlayerFeats>, Partial<PlayerFeats>][] = [
    ['malpractice', { doctorKills: 5 }, { doctorKills: 4 }],
    ['holy-trinity', { heldAllArchdioceses: true }, { heldAllArchdioceses: false }],
    ['usurper', { rivalWins: 2 }, { rivalWins: 1 }],
    ['kingmaker', { winningVotes: 4 }, { winningVotes: 3 }],
    ['dark-horse', { lastAfterRound3: true }, { lastAfterRound3: false }],
    ['grand-tour', { electorRounds: { trier: 1, koln: 1, mainz: 1, rhein: 1, saxony: 1, bohemia: 1 } }, { electorRounds: { trier: 4, koln: 1, mainz: 1, rhein: 1, saxony: 1 } }],
    ['buying-salvation', { indulgenceRounds: [1, 2, 5] }, { indulgenceRounds: [1, 2] }],
    ['regicide', { emperorKills: 2 }, { emperorKills: 1 }],
    ['first-do-no-harm', { doctorHeals: 5 }, { doctorHeals: 4 }],
    ['first-do-no-harm', { doctorHeals: 5 }, { doctorHeals: 5, doctorHarms: 1 }],
    ['plague-year', { mostAgingDeaths: 3 }, { mostAgingDeaths: 2 }],
    ['eminence-grise', { grayEminenceElector: true }, { grayEminenceElector: false }],
    ['last-minute-coup', { wonThroneInFinalRound: true }, { wonThroneInFinalRound: false }],
    ['castle-guard', { heldThreeCastles: true }, { heldThreeCastles: false }],
    ['always-the-bridesmaid', { rivalLosses: 2 }, { rivalLosses: 1 }]
  ];
  it.each(cases)('%s: %o earns it, %o does not', (id, enough, tooLittle) => {
    const yes = finishedGame();
    Object.assign(yes.feats![0], enough);
    expect(earned(yes, 0)).toEqual([id]);
    const no = finishedGame();
    Object.assign(no.feats![0], tooLittle);
    expect(earned(no, 0)).toEqual([]);
  });

  it('shadow-behind-the-throne needs a win (shared is fine) and never having been Emperor', () => {
    const data = finishedGame();
    data.players[1].victoryPoints = 10;
    expect(earned(data, 0)).toEqual([]); // co-winner, but was Emperor
    expect(earned(data, 1)).toEqual(['shadow-behind-the-throne']);
    expect(earned(data, 2)).toEqual([]);
    data.feats![1].wasEmperor = true;
    expect(earned(data, 1)).toEqual([]);
  });

  it('matchmaker needs all three opponents', () => {
    const data = finishedGame(4);
    data.feats![0].marriedInto = [1, 3];
    expect(earned(data, 0)).toEqual([]);
    data.feats![0].marriedInto = [1, 3, 2];
    expect(earned(data, 0)).toEqual(['matchmaker']);
  });

  it('lord-of-the-cities needs eight cities and 4 players', () => {
    const build = (players: number, cities: number) => {
      const data = finishedGame(players);
      data.feats![0].mostCitiesRuled = cities;
      return earned(data, 0);
    };
    expect(build(4, 8)).toEqual(['lord-of-the-cities']);
    expect(build(4, 7)).toEqual([]);
    expect(build(3, 8)).toEqual([]);
  });

  it('dark-horse and first-do-no-harm need a win', () => {
    const data = finishedGame();
    Object.assign(data.feats![1], { lastAfterRound3: true, doctorHeals: 5 });
    expect(earned(data, 1)).toEqual([]);
  });

  it('emperors-new-clothes needs the final Emperor in last place, but not level with everyone', () => {
    const data = finishedGame();
    data.emperorPlayer = 2;
    expect(earned(data, 2)).toEqual(['emperors-new-clothes']);
    data.players[1].victoryPoints = 6;
    expect(earned(data, 1)).toEqual([]);
    expect(earned(data, 2)).toEqual(['emperors-new-clothes']);
    data.players.forEach(p => { p.victoryPoints = 6; });
    data.feats![2].wasEmperor = true;
    expect(earned(data, 2)).toEqual([]);
  });

  it('return-of-the-king needs a win, the throne at the start and end but not throughout, and 4 players', () => {
    const build = (players: number, finalEmperor: number) => {
      const data = finishedGame(players);
      data.emperorPlayer = finalEmperor;
      data.feats![0].lostThrone = true;
      return data;
    };
    expect(earned(build(4, 0), 0)).toEqual(['return-of-the-king']);
    expect(earned(build(4, 1), 0)).toEqual([]);
    expect(earned(build(3, 0), 0)).toEqual([]);
    const neverLost = build(4, 0);
    neverLost.feats![0].lostThrone = false;
    expect(earned(neverLost, 0)).toEqual([]);
    const notStarter = build(4, 0);
    notStarter.feats![0].startedAsEmperor = false;
    expect(earned(notStarter, 0)).toEqual([]);
    const notWinner = build(4, 0);
    notWinner.players[1].victoryPoints = 12;
    expect(earned(notWinner, 0)).toEqual([]);
  });

  it('landslide needs a lead of 5 VP and 4 players', () => {
    const build = (players: number, vp: number) => {
      const data = finishedGame(players);
      data.players[0].victoryPoints = vp;
      return earned(data, 0);
    };
    expect(build(4, 13)).toEqual(['landslide']); // second place has 8
    expect(build(4, 12)).toEqual([]);
    expect(build(3, 13)).toEqual([]);
  });

  it('last-minute-coup and royal-treasury need a win', () => {
    const data = finishedGame();
    data.players[0].thalers = 4;
    expect(earned(data, 0)).toEqual([]);
    data.players[0].thalers = 5;
    expect(earned(data, 0)).toEqual(['royal-treasury']);
    data.players[1].thalers = 5;
    data.feats![1].wonThroneInFinalRound = true;
    expect(earned(data, 1)).toEqual([]);
  });

  it('by-a-whisker needs a sole win by exactly 1 VP', () => {
    const data = finishedGame();
    data.players[1].victoryPoints = 9;
    expect(earned(data, 0)).toEqual(['by-a-whisker']);
    data.players[2].victoryPoints = 10;
    expect(earned(data, 0)).toEqual([]);
  });

  it('family-seat and imperial-glory need 4 players; golden-age needs 3', () => {
    const build = (players: number, vp: number, rounds: number) => {
      const data = finishedGame(players);
      data.players[0].victoryPoints = vp;
      data.players[1].victoryPoints = vp - 3; // neither a whisker nor a landslide
      data.feats![0].electorRounds = { saxony: rounds };
      return earned(data, 0);
    };
    expect(build(4, 25, 5)).toEqual(['family-seat', 'imperial-glory']);
    expect(build(4, 24, 4)).toEqual([]);
    expect(build(4, 30, 4)).toEqual(['imperial-glory']);
    expect(build(3, 29, 5)).toEqual([]);
    expect(build(3, 30, 5)).toEqual(['golden-age']);
  });

  it('awards nothing in 2-player, unfinished or cancelled games, or to dropped seats', () => {
    const feats = { marriedInto: [1, 2, 3], doctorKills: 5, rivalWins: 2, winningVotes: 4, heldAllArchdioceses: true };
    const build = (players = 3) => {
      const data = finishedGame(players);
      Object.assign(data.feats![0], feats);
      return data;
    };
    expect(earned(build(4), 0)).toHaveLength(5);
    expect(earned(build(3), 0)).not.toContain('matchmaker');
    expect(earned(build(2), 0)).toEqual([]);
    expect(earned(Object.assign(build(), { phase: 'phase_4_actions' }), 0)).toEqual([]);
    expect(earned(Object.assign(build(), { cancelled: true }), 0)).toEqual([]);
    const dropped = build();
    dropped.players[0].dropped = true;
    expect(earned(dropped, 0)).toEqual([]);
  });
});

describe('recording feats', () => {
  it('counts Doctor kills by card and by Köln, but not mere aging', () => {
    const data = init(3, [], {}, 'doctor-feats');
    const p = currentPlayer(data) as number;
    const victim = (p + 1) % 3;
    seatElectors(data, { koln: p });
    data.electorates.rhein.aristocratSpaces = [
      { id: 'a', player: victim, side: 'baron', age: 45 },
      { id: 'b', player: victim, side: 'couple', age: 45 },
      { id: 'c', player: victim, side: 'baron', age: 25 },
      null, null
    ];
    const target = (spaceIndex: number) => ({ electorate: 'rhein', spaceIndex });
    move(data, { type: 'buy_action_card', cardId: 'doctor', targetData: target(0) }, p);
    expect(data.feats![p].doctorKills).toBe(1);
    data.activePlayerIndex = p;
    move(data, { type: 'use_privilege', electorate: 'koln', targetData: target(1) }, p);
    expect(data.feats![p].doctorKills).toBe(2);
    data.activePlayerIndex = p;
    move(data, { type: 'buy_action_card', cardId: 'doctor', targetData: target(2) }, p);
    expect(data.feats![p].doctorKills).toBe(2);
  });

  it('tells healing, harming and killing the Emperor apart', () => {
    const data = init(3, [], {}, 'regicide-feats');
    const p = (data.emperorPlayer + 1) % 3;
    const doctor = (targetData: Record<string, unknown>) => {
      data.activePlayerIndex = p;
      data.cardSupply.doctor = 1;
      move(data, { type: 'buy_action_card', cardId: 'doctor', targetData }, p);
    };
    data.electorates.rhein.aristocratSpaces = [{ id: 'own', player: p, side: 'baron', age: 35 }, null, null, null, null];
    doctor({ electorate: 'rhein', spaceIndex: 0 });
    expect(data.feats![p]).toMatchObject({ doctorHeals: 1, doctorHarms: 0, emperorKills: 0 });
    data.emperorNoble!.age = 35;
    doctor({ isEmperor: true });
    expect(data.feats![p]).toMatchObject({ doctorHeals: 1, doctorHarms: 1, emperorKills: 0 });
    doctor({ isEmperor: true });
    expect(data.feats![p]).toMatchObject({ doctorHeals: 1, doctorHarms: 2, doctorKills: 1, emperorKills: 1 });
  });

  it('counts Elector rounds, and who is last after round 3', () => {
    const data = init(3, [], {}, 'round-feats');
    seatElectors(data, { trier: 1, saxony: 1, rhein: 2 });
    data.round = 2;
    data.players.forEach((p, i) => { p.victoryPoints = [5, 3, 3][i]; });
    executeEndOfRound(data);
    expect(data.feats!.some(f => f.lastAfterRound3)).toBe(false);
    executeEndOfRound(data);
    expect(data.feats!.map(f => f.lastAfterRound3)).toEqual([false, true, true]);
    expect(data.feats!.map(f => f.electorRounds)).toEqual([{}, { trier: 2, saxony: 2 }, { rhein: 2 }]);
  });

  it('checks the three archdioceses at the end of a round', () => {
    const data = init(3, [], {}, 'trinity-feats');
    seatElectors(data, { trier: 1, koln: 1, mainz: 2 });
    executeEndOfRound(data);
    expect(data.feats!.some(f => f.heldAllArchdioceses)).toBe(false);
    seatElectors(data, { trier: 1, koln: 1, mainz: 1 });
    executeEndOfRound(data);
    expect(data.feats!.map(f => f.heldAllArchdioceses)).toEqual([false, true, false]);
  });

  it('spots knights on three castles and a Gray Eminence as Elector', () => {
    const data = init(3, [], {}, 'castle-feats');
    const p = currentPlayer(data) as number;
    for (const e of Object.values(data.electorates)) e.castleSpaces.fill(null);
    data.players[p].knightsInSupply = 3;
    const place = (electorate: ElectorateId, spaceIndex: number) => {
      data.activePlayerIndex = p;
      move(data, { type: 'place_or_move_knight', to: { electorate, spaceType: 'castle', spaceIndex } }, p);
    };
    place('koln', 0);
    place('koln', 1);
    expect(data.feats![p].heldThreeCastles).toBe(false);
    place('mainz', 0);
    expect(data.feats![p].heldThreeCastles).toBe(true);

    seatElectors(data, { trier: 1 });
    data.electorates.rhein.elector = { id: 'gray-eminence-2-1', player: 2, side: 'baron', age: 45 };
    executeEndOfRound(data);
    expect(data.feats!.map(f => f.grayEminenceElector)).toEqual([false, false, true]);
  });

  it('counts every city in the electorates a seat holds, keeping the best round', () => {
    const data = init(4, [], {}, 'city-feats');
    for (const e of Object.values(data.electorates)) e.citySpaces.fill(null);
    data.electorates.trier.citySpaces = [{ id: 'a', player: 1 }, { id: 'b', player: 2 }, { id: 'c', player: 'empire' }];
    data.electorates.rhein.citySpaces[1] = { id: 'd', player: 3 };
    data.electorates.saxony.citySpaces[0] = { id: 'e', player: 1 };
    seatElectors(data, { trier: 1, rhein: 1, koln: 2 });
    executeEndOfRound(data);
    expect(data.feats!.map(f => f.mostCitiesRuled)).toEqual([0, 4, 0, 0]);
    seatElectors(data, { saxony: 1, trier: 3 });
    executeEndOfRound(data);
    expect(data.feats!.map(f => f.mostCitiesRuled)).toEqual([0, 4, 0, 3]);
  });

  it.each(['rival', 'emperor'] as const)('records an election won by the %s', winner => {
    const data = init(3, [], {}, 'election-feats');
    const emperor = data.emperorPlayer;
    const rival = (emperor + 1) % 3;
    const voter = (emperor + 2) % 3;
    seatElectors(data, { trier: voter, koln: voter });
    data.phase = 'phase_6_elect_emperor';
    data.rivalPlayer = rival;
    data.players[emperor].vote = 'emperor';
    data.players[rival].vote = 'rival';
    data.players[voter].vote = winner;
    executeEmperorElection(data);
    const won = winner === 'rival';
    expect(data.feats![emperor]).toMatchObject({ rivalWins: 0, rivalLosses: 0, winningVotes: 0, lostThrone: won });
    expect(data.feats![rival]).toMatchObject({ rivalWins: won ? 1 : 0, rivalLosses: won ? 0 : 1, wasEmperor: won, wonThroneInFinalRound: false, winningVotes: 0 });
    expect(data.feats![voter]).toMatchObject({ winningVotes: 1, wasEmperor: false });
  });

  it('counts inheriting the throne from a dropped player as being Emperor', () => {
    let data = init(4, [], {}, 'drop-feats');
    while (round(data) < 2) {
      const active = currentPlayer(data)!;
      data = moveAI(data, Array.isArray(active) ? active[0] : active);
    }
    const heir = (data.emperorPlayer + 1) % 4;
    dropPlayer(data, data.emperorPlayer);
    expect(data.emperorPlayer).toBe(heir);
    expect(data.feats![heir].wasEmperor).toBe(true);
  });

  it.each([2, 3, 4])('agrees with the game log over whole %i-player bot games, and survives replay', players => {
    for (let g = 0; g < 4; g++) {
      const data = playBots(players, `feats-${players}-${g}`);
      const count = (test: (message: string, player?: number) => boolean) =>
        data.log.filter(e => test(e.message, e.player)).length;
      data.players.forEach((p, seat) => {
        const f = data.feats![seat];
        // The accepting player is the one the log entry belongs to.
        const partners = data.log.filter(e => e.message.includes(' accepted: ') && e.message.includes(`${p.name} gains 1 VP`)).map(e => e.player);
        expect(f.marriedInto).toEqual([...new Set(partners)]);
        expect(f.doctorKills).toBe(count((m, by) => by === seat && m.includes('who was already 45 and died')));
        expect(f.emperorKills).toBe(count((m, by) => by === seat && m.includes(' on Emperor ') && m.includes('who was already 45 and died')));
        expect(f.doctorHeals).toBe(count((m, by) => by === seat && /used Doctor.*? on their /.test(m)));
        expect(f.doctorHeals + f.doctorHarms).toBe(count((m, by) => by === seat && m.includes('used Doctor')));
        expect(f.indulgenceRounds).toEqual([...new Set(data.log.filter(e => e.player === seat && e.message.includes('used Indulgence')).map(e => e.round))]);
        const wins = data.log.filter(e => e.player === seat && e.message.includes('and becomes Emperor.'));
        expect(f.wonThroneInFinalRound).toBe(wins.some(e => e.round === 5));
        expect(f.rivalLosses).toBe(count((m, by) => by === seat && m.includes('took the Rival card')) - wins.length);
        const deaths = data.log.filter(e => e.phase === 'phase_2_aging' && e.message.startsWith(`${p.name} lost `)).map(e =>
          [...e.message.matchAll(/(\d+) (?:Baron|Couple)s in|\ba (?:Baron|Couple) in|the Elector of|the Emperor \(/g)]
            .reduce((sum, match) => sum + Number(match[1] ?? 1), 0));
        expect(f.mostAgingDeaths).toBe(Math.max(0, ...deaths));
        expect(f.winningVotes).toBe(count((m, by) => by === seat && m.includes('gains 1 VP for voting for the winner')));
        expect(f.rivalWins).toBe(count((m, by) => by === seat && m.includes('and becomes Emperor.')));
      });
      expect(replay(data)).toEqual(data);

      const results = achievements(data);
      achievementResultsSchema(achievementDefinitions(), players).parse(results);

      // A game started before feats existed gets the same awards, untouched.
      const legacy = structuredClone(data);
      delete legacy.feats;
      const before = JSON.stringify(legacy);
      expect(achievements(legacy)).toEqual(results);
      expect(JSON.stringify(legacy)).toBe(before);
    }
  }, 30_000);
});
