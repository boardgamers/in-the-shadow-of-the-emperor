/**
 * Game-authored achievements for Boardgamers.space.
 *
 * The phases record feats in `data.feats` as they happen, and `earnedAchievements`
 * turns them into awards once the game is over.
 */

import type { AchievementManifest, SeatAchievements } from '@boardgamers/protocol/engine';
import type { GameData, PlayerFeats } from './types.js';

/** Every achievement needs a game that started with at least this many players. */
const MIN_PLAYERS = 3;
export const ROUNDS = 5;

/**
 * Never reuse an id for a different challenge, and increment `revision` whenever
 * anything in this manifest changes.
 */
const MANIFEST: AchievementManifest = {
  revision: 1,
  achievements: [
    {
      id: 'matchmaker',
      name: 'Matchmaker',
      description: 'Marry a daughter to a Baron of each of your three opponents in one game. (4 players)'
    },
    {
      id: 'lord-of-the-cities',
      name: 'Lord of the Cities',
      description: 'At the end of a round, be Elector of electorates that contain at least eight cities in total. Your own, your opponents\' and Imperial cities all count. (4 players)'
    },
    {
      id: 'malpractice',
      name: 'Malpractice',
      description: "Kill five of your opponents' 45-year-old nobles in one game with the Doctor card or Köln's privilege. (3–4 players)"
    },
    {
      id: 'holy-trinity',
      name: 'Holy Trinity',
      description: 'Hold the Elector seats of Trier, Köln and Mainz at the end of the same round. (3–4 players)'
    },
    {
      id: 'usurper',
      name: 'Usurper',
      description: 'Win the throne as the Rival in two different rounds of one game. (3–4 players)'
    },
    {
      id: 'kingmaker',
      name: 'Kingmaker',
      description: 'Score the VP for voting for the winner in four Imperial elections of one game, as neither Emperor nor Rival. (3–4 players)'
    },
    {
      id: 'shadow-behind-the-throne',
      name: 'The Shadow Behind the Throne',
      description: 'Win or share the win without ever being Emperor. (3–4 players)'
    },
    {
      id: 'return-of-the-king',
      name: 'The Return of the King',
      description: 'Start as Emperor, lose the throne, win it back to be Emperor at the end of the game, and win or share the win. (4 players)'
    },
    {
      id: 'family-seat',
      name: 'Family Seat',
      description: 'Be Elector of the same electorate at the end of all five rounds. (4 players)'
    },
    {
      id: 'imperial-glory',
      name: 'Imperial Glory',
      description: 'Finish the game with 25 or more VP. (4 players)'
    },
    {
      id: 'by-a-whisker',
      name: 'By a Whisker',
      description: 'Win alone, exactly 1 VP ahead of second place. (3–4 players)'
    },
    {
      id: 'dark-horse',
      name: 'Dark Horse',
      description: 'Win or share the win after being last, or tied for last, at the end of round 3. (3–4 players)'
    },
    {
      id: 'grand-tour',
      name: 'Grand Tour',
      description: 'Be Elector of six different electorates during one game, counted at the end of each round. (3–4 players)'
    },
    {
      id: 'buying-salvation',
      name: 'Buying Salvation',
      description: 'Buy Indulgence in three different rounds of one game. (3–4 players)'
    },
    {
      id: 'golden-age',
      name: 'Golden Age',
      description: 'Finish the game with 30 or more VP. (3 players)'
    },
    {
      id: 'regicide',
      name: 'Regicide',
      description: "Kill an opponent's Emperor noble twice in one game with the Doctor card or Köln's privilege. (3–4 players)"
    },
    {
      id: 'first-do-no-harm',
      name: 'First, Do No Harm',
      description: "Win or share the win after using the Doctor card or Köln's privilege at least five times, never on an opponent's noble. (3–4 players)"
    },
    {
      id: 'emperors-new-clothes',
      name: "The Emperor's New Clothes",
      description: 'Be Emperor at the end of the game and finish last or tied for last. (3–4 players)'
    },
    {
      id: 'plague-year',
      name: 'Plague Year',
      description: 'Lose three or more nobles in a single Aging phase. (3–4 players)'
    },
    {
      id: 'eminence-grise',
      name: 'Éminence Grise',
      description: 'Have your Gray Eminence become an Elector. (3–4 players)'
    },
    {
      id: 'landslide',
      name: 'Landslide',
      description: 'Win alone, at least 5 VP ahead of second place. (4 players)'
    },
    {
      id: 'last-minute-coup',
      name: 'Last-Minute Coup',
      description: 'Win the throne as the Rival in round 5, and win or share the win. (3–4 players)'
    },
    {
      id: 'castle-guard',
      name: 'Castle Guard',
      description: 'Have your knights on three castles at the same time. (3–4 players)'
    },
    {
      id: 'royal-treasury',
      name: 'Royal Treasury',
      description: 'Win or share the win with at least 5 thalers left. (3–4 players)'
    },
    {
      id: 'always-the-bridesmaid',
      name: 'Always the Bridesmaid',
      description: 'Lose two Imperial elections as the Rival in one game. (3–4 players)'
    }
  ]
};

export function achievementManifest(): AchievementManifest {
  return structuredClone(MANIFEST);
}

export function createFeats(playerCount: number, startingEmperor: number): PlayerFeats[] {
  return Array.from({ length: playerCount }, (_, seat) => ({
    marriedInto: [],
    doctorKills: 0,
    rivalWins: 0,
    winningVotes: 0,
    startedAsEmperor: seat === startingEmperor,
    wasEmperor: seat === startingEmperor,
    lostThrone: false,
    heldAllArchdioceses: false,
    mostCitiesRuled: 0,
    doctorHeals: 0,
    doctorHarms: 0,
    emperorKills: 0,
    indulgenceRounds: [],
    electorRounds: {},
    lastAfterRound3: false,
    rivalLosses: 0,
    wonThroneInFinalRound: false,
    heldThreeCastles: false,
    mostAgingDeaths: 0,
    grayEminenceElector: false
  }));
}

/** The seat's feats to update, or undefined for a game started before feats were tracked. */
export function featsOf(data: GameData, player: number): PlayerFeats | undefined {
  return data.feats?.[player];
}

/** Call after a player puts a knight on a castle. */
export function recordCastleFeat(data: GameData, player: number): void {
  const castles = Object.values(data.electorates)
    .flatMap(e => e.castleSpaces)
    .filter(knight => knight?.player === player).length;
  const feats = featsOf(data, player);
  if (feats && castles >= 3) feats.heldThreeCastles = true;
}

/** Call once at the end of every round, before anything is reset. */
export function recordEndOfRoundFeats(data: GameData): void {
  const { trier, koln, mainz } = data.electorates;
  const holder = trier.elector?.player;
  if (holder !== undefined && koln.elector?.player === holder && mainz.elector?.player === holder) {
    const feats = featsOf(data, holder);
    if (feats) feats.heldAllArchdioceses = true;
  }

  const citiesRuled = data.players.map(() => 0);
  for (const electorate of Object.values(data.electorates)) {
    if (!electorate.elector) continue;
    const ruler = electorate.elector.player;
    citiesRuled[ruler] += electorate.citySpaces.filter(city => city !== null).length;
    const feats = featsOf(data, ruler);
    if (!feats) continue;
    feats.electorRounds[electorate.id] = (feats.electorRounds[electorate.id] ?? 0) + 1;
    if (electorate.elector.id.startsWith('gray-eminence-')) feats.grayEminenceElector = true;
  }
  citiesRuled.forEach((cities, seat) => {
    const feats = featsOf(data, seat);
    if (feats) feats.mostCitiesRuled = Math.max(feats.mostCitiesRuled, cities);
  });

  if (data.round === 3) {
    const scores = data.players.filter(p => !p.dropped).map(p => p.victoryPoints);
    const lowest = Math.min(...scores);
    // If everyone is level, nobody is behind.
    if (lowest < Math.max(...scores)) {
      for (const player of data.players) {
        const feats = featsOf(data, player.id);
        if (feats && player.victoryPoints === lowest) feats.lastAfterRound3 = true;
      }
    }
  }
}

/** Awards for a finished game whose feats were tracked from the start. */
export function earnedAchievements(data: GameData): SeatAchievements[] {
  const finished = data.phase === 'game_ended' && !data.cancelled;
  const [topScore, secondScore] = data.players.map(p => p.victoryPoints).sort((a, b) => b - a);
  // Dropped players keep their score but do not finish the game, so they cannot be last.
  const lowestScore = Math.min(...data.players.filter(p => !p.dropped).map(p => p.victoryPoints));
  const threePlayers = data.players.length === 3;
  const fourPlayers = data.players.length === 4;

  return data.players.map(player => {
    const feats = featsOf(data, player.id);
    if (!finished || !feats || player.dropped || data.players.length < MIN_PLAYERS) {
      return { seat: player.id, earned: [] };
    }

    const won = player.victoryPoints === topScore;
    const roundsPerElectorate = Object.values(feats.electorRounds);
    const conditions: Record<string, boolean> = {
      'matchmaker': fourPlayers && feats.marriedInto.length === 3,
      'lord-of-the-cities': fourPlayers && feats.mostCitiesRuled >= 8,
      'malpractice': feats.doctorKills >= 5,
      'holy-trinity': feats.heldAllArchdioceses,
      'usurper': feats.rivalWins >= 2,
      'kingmaker': feats.winningVotes >= 4,
      'shadow-behind-the-throne': won && !feats.wasEmperor,
      'return-of-the-king':
        fourPlayers && won && feats.startedAsEmperor && feats.lostThrone && data.emperorPlayer === player.id,
      'family-seat': fourPlayers && roundsPerElectorate.includes(ROUNDS),
      'imperial-glory': fourPlayers && player.victoryPoints >= 25,
      'by-a-whisker': won && topScore - secondScore === 1,
      'dark-horse': won && feats.lastAfterRound3,
      'grand-tour': roundsPerElectorate.length >= 6,
      'buying-salvation': feats.indulgenceRounds.length >= 3,
      'golden-age': threePlayers && player.victoryPoints >= 30,
      'regicide': feats.emperorKills >= 2,
      'first-do-no-harm': won && feats.doctorHeals >= 5 && feats.doctorHarms === 0,
      'emperors-new-clothes':
        data.emperorPlayer === player.id && player.victoryPoints === lowestScore && lowestScore < topScore,
      'plague-year': feats.mostAgingDeaths >= 3,
      'eminence-grise': feats.grayEminenceElector,
      'landslide': fourPlayers && won && topScore - secondScore >= 5,
      'last-minute-coup': won && feats.wonThroneInFinalRound,
      'castle-guard': feats.heldThreeCastles,
      'royal-treasury': won && player.thalers >= 5,
      'always-the-bridesmaid': feats.rivalLosses >= 2
    };
    return { seat: player.id, earned: Object.keys(conditions).filter(id => conditions[id]) };
  });
}
