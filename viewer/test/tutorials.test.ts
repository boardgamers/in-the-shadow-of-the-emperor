import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'vitest';
import { createTutorial } from '@boardgamers/protocol/tutorial';
import { EN_MESSAGES } from '../src/locales/en.js';
import { SUPPORTED_LOCALES } from '../src/i18n.js';
import { createChapterOptions } from '../src/tutorials/chapters.js';
import { TUTORIAL_CHAPTERS, TUTORIAL_SECTIONS, type TutorialChapterId } from '../src/tutorials/metadata.js';
import { buildRecapFrames, describeLiveTransition, diffBoardStates, findSinceLastTurnRange } from '../src/recap.js';
import { currentPlayer, init, move as applyEngineMove, moveAI } from '../../engine/src/index.js';
import type { Move } from '../../engine/src/types.js';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    }
  };
}

describe('Tutorial metadata', () => {
  it('conforms to BGS tutorialInfoSchema constraints', () => {
    const idRe = /^[a-z0-9][a-z0-9-]*$/;
    const sectionIds = new Set<string>();
    for (const section of TUTORIAL_SECTIONS) {
      assert.match(section.id, idRe);
      assert.ok(!sectionIds.has(section.id), `Duplicate section id: ${section.id}`);
      sectionIds.add(section.id);
      assert.ok(section.title.length >= 1 && section.title.length <= 150);
      assert.ok(section.description.length <= 500);
    }

    const chapterIds = new Set<string>();
    assert.ok(TUTORIAL_CHAPTERS.length >= 1 && TUTORIAL_CHAPTERS.length <= 30);
    for (const chapter of TUTORIAL_CHAPTERS) {
      assert.match(chapter.id, idRe);
      assert.ok(!chapterIds.has(chapter.id), `Duplicate chapter id: ${chapter.id}`);
      chapterIds.add(chapter.id);
      assert.ok(Number.isInteger(chapter.version) && chapter.version >= 1);
      assert.ok(chapter.title.length >= 1 && chapter.title.length <= 150);
      assert.ok(chapter.description.length <= 500);
      assert.ok(sectionIds.has(chapter.section), `Unknown section: ${chapter.section}`);
    }
  });
});

describe('Interactive tutorial chapters', () => {
  const walkthroughs: Record<TutorialChapterId, { actions: ('continue' | Move)[]; assertFinal: (state: any) => void }> = {
    'actions-and-power': {
      actions: [
        'continue',
        { type: 'place_or_move_knight', to: { electorate: 'rhein', spaceType: 'aristocrat', spaceIndex: 4 } },
        { type: 'buy_action_card', cardId: 'ordinance', targetData: { electorate: 'rhein', spaceIndex: 1 } },
        { type: 'pass_action_phase' },
        { type: 'select_elector', electorate: 'rhein', spaceIndex: 1 },
        { type: 'tie_break_elector', electorate: 'saxony', chosenPlayer: 2 }
      ],
      assertFinal: (state) => {
        assert.equal(state.electorates.rhein.elector?.player, 0);
        assert.equal(state.electorates.saxony.elector?.player, 2);
        assert.ok(state.players[0].victoryPoints >= 3);
      }
    },
    'knights-and-privileges': {
      actions: [
        'continue',
        { type: 'use_privilege', electorate: 'rhein', targetData: { electorate: 'koln', spaceIndex: 0 } },
        { type: 'place_or_move_knight', to: { electorate: 'koln', spaceType: 'castle', spaceIndex: 0 } },
        { type: 'buy_action_card', cardId: 'promotion', targetData: { electorate: 'saxony', spaceIndex: 0 } },
        { type: 'use_privilege', electorate: 'brandenburg' },
        { type: 'pass_action_phase' },
        { type: 'place_gray_eminence', electorate: 'saxony' }
      ],
      assertFinal: (state) => {
        assert.equal(state.electorates.koln.castleSpaces[0]?.player, 0);
        assert.ok(
          state.electorates.saxony.grayEminence?.player === 0 ||
            state.electorates.saxony.elector?.player === 0
        );
      }
    },
    'cities-and-income': {
      actions: [
        'continue',
        { type: 'buy_action_card', cardId: 'ordinance', targetData: { electorate: 'saxony', spaceIndex: 2 } },
        { type: 'pass_action_phase' },
        {
          type: 'buy_action_card',
          cardId: 'permit',
          targetData: { electorate: 'bohemia', spaceIndex: 0, side: 'couple' }
        }
      ],
      assertFinal: (state) => {
        assert.equal(state.round, 3);
        assert.equal(state.players[0].citiesInSupply, 0);
        assert.equal(state.players[0].victoryPoints, 6);
        assert.equal(state.players[0].thalers, 7); // 12 cap - 5 Permit Couple
      }
    },
    'aging-and-doctor': {
      actions: [
        'continue',
        { type: 'use_privilege', electorate: 'koln', targetData: { electorate: 'koln', isElectorSlot: true } },
        { type: 'buy_action_card', cardId: 'doctor', targetData: { electorate: 'mainz', isElectorSlot: true } },
        {
          type: 'buy_action_card',
          cardId: 'move',
          targetData: { fromElectorate: 'trier', fromSpaceIndex: 0, toElectorate: 'mainz', toSpaceIndex: 0 }
        },
        { type: 'pass_action_phase' }
      ],
      assertFinal: (state) => {
        assert.equal(state.electorates.koln.elector?.age, 45); // Aged 35 -> 45 in Round 3 Phase II (survived!)
        assert.equal(state.electorates.mainz.elector?.player, 0);
        assert.ok(state.players[0].victoryPoints >= 6);
      }
    },
    'descendants-and-marriage': {
      actions: [
        'continue',
        { type: 'place_son', electorate: 'trier', spaceIndex: 0 },
        { type: 'respond_marriage', accept: true },
        {
          type: 'buy_action_card',
          cardId: 'foreign_kings_daughter',
          targetData: { electorate: 'saxony', spaceIndex: 0 }
        },
        { type: 'pass_action_phase' },
        { type: 'propose_marriage', targetPlayer: 1, electorate: 'mainz', spaceIndex: 0 }
      ],
      assertFinal: (state) => {
        assert.equal(state.round, 3);
        const mainzNoble = state.electorates.mainz.aristocratSpaces[0];
        assert.ok(mainzNoble && 'side' in mainzNoble && mainzNoble.side === 'couple');
        assert.ok(state.players[0].victoryPoints >= 3);
      }
    },
    'imperial-election': {
      actions: [
        'continue',
        'continue',
        { type: 'buy_action_card', cardId: 'excommunication' },
        { type: 'buy_action_card', cardId: 'pope' },
        { type: 'buy_action_card', cardId: 'rival' },
        { type: 'select_election_card_target', electorate: 'bohemia' },
        { type: 'select_new_emperor_noble', electorate: 'trier', spaceIndex: 0 },
        { type: 'emperor_place_city', electorate: 'trier', spaceIndex: 0 }
      ],
      assertFinal: (state) => {
        assert.equal(state.emperorPlayer, 0);
        assert.equal(state.empireCitiesInSupply, 1);
      }
    }
  };

  for (const chapter of TUTORIAL_CHAPTERS) {
    it(`completes, persists, and restores chapter "${chapter.id}" deterministically`, async () => {
      const storage = createMemoryStorage();
      const progressEvents: unknown[] = [];
      const controller = await createTutorial({
        ...createChapterOptions(chapter.id),
        storage,
        onProgress: (p) => progressEvents.push(p)
      });

      const walkthrough = walkthroughs[chapter.id];
      for (const action of walkthrough.actions) {
        if (action === 'continue') {
          const ok = await controller.continue();
          assert.equal(ok, true, `${chapter.id}: continue failed at step ${controller.snapshot.step}`);
        } else {
          const ok = await controller.play(action);
          assert.equal(
            ok,
            true,
            `${chapter.id}: move ${action.type} failed at step ${controller.snapshot.step}: ${controller.snapshot.error}`
          );
        }
      }

      assert.equal(controller.snapshot.completed, true, `${chapter.id} should be completed`);
      assert.ok(progressEvents.length > 0);
      walkthrough.assertFinal(controller.snapshot.state);

      const completedState = structuredClone(controller.snapshot.state);
      controller.destroy();

      // Re-open with same storage and verify deterministic replay restore
      const restored = await createTutorial({
        ...createChapterOptions(chapter.id),
        storage
      });
      assert.equal(restored.snapshot.completed, true);
      assert.deepEqual(restored.snapshot.state, completedState);
      restored.destroy();
    });
  }

  it('rejects off-lesson moves with helpful error and supports previousStep / restartStep / restart', async () => {
    const storage = createMemoryStorage();
    const controller = await createTutorial({
      ...createChapterOptions('actions-and-power'),
      storage
    });

    await controller.continue();
    assert.equal(controller.snapshot.step, 1);

    // Off-lesson move (passing instead of deploying knight in Rhein)
    const rejected = await controller.play({ type: 'pass_action_phase' });
    assert.equal(rejected, false);
    assert.ok(controller.snapshot.error.length > 0);
    assert.equal(controller.snapshot.step, 1);

    // Valid move advances to step 2
    const accepted = await controller.play({
      type: 'place_or_move_knight',
      to: { electorate: 'rhein', spaceType: 'aristocrat', spaceIndex: 4 }
    });
    assert.equal(accepted, true);
    assert.equal(controller.snapshot.step, 2);
    assert.equal(controller.snapshot.error, '');

    // previousStep rewinds back to step 1 cleanly
    await controller.previousStep();
    assert.equal(controller.snapshot.step, 1);
    assert.equal(controller.snapshot.state.electorates.rhein.aristocratSpaces[4], null);

    // restart goes back to step 0
    await controller.restart();
    assert.equal(controller.snapshot.step, 0);
    controller.destroy();
  });
});

describe('Play-by-play recap and board diffing', () => {
  it('splits automated multi-phase transitions (Electors, Income, Aging) into dedicated recap frames', () => {
    let game = init(3, [], {}, 'recap-multi-phase-seed');
    // Play through Round 1 into Round 2 using deterministic bots
    let steps = 0;
    while (game.round < 2 && steps++ < 40) {
      const cur = currentPlayer(game);
      const seat = Array.isArray(cur) ? cur[0] : (cur as number);
      game = moveAI(game, seat);
    }
    assert.equal(game.round, 2);

    const range = findSinceLastTurnRange(game, undefined);
    assert.ok(range && range.endIndex > range.startIndex);

    const frames = buildRecapFrames(game, 0, game.history!.length);
    assert.ok(frames.length > 0);
    // Should contain dedicated automated phase frames for Income and Aging!
    assert.ok(frames.some((f) => f.phase === 'phase_2_aging' && f.isPhaseEvent));
    assert.ok(frames.some((f) => f.phase === 'phase_1_income' && f.isPhaseEvent));
    const agingFrame = frames.find((f) => f.phase === 'phase_2_aging')!;
    assert.equal(agingFrame.sound, 'aging');
  });

  it('diffs board pieces and produces floating badges & live callouts', () => {
    const before = init(3, [], {}, 'diff-live-seed');
    const actor = currentPlayer(before) as number;
    const after = applyEngineMove(structuredClone(before), {
      type: 'place_or_move_knight',
      to: { electorate: 'trier', spaceType: 'aristocrat', spaceIndex: 2 }
    }, actor);

    const diff = diffBoardStates(before, after);
    assert.ok(diff.addedRegions.includes('trier-aristocrat-3'));
    assert.ok(diff.changedRegions.includes('trier-aristocrat-3'));

    const summary = describeLiveTransition(before, after);
    assert.ok(summary !== null);
    assert.equal(summary.sound, 'knight');
    assert.ok(summary.lines.length > 0);
  });

  it('screams only when the Doctor kills a noble', () => {
    const soundFor = (age: 35 | 45) => {
      const before = init(3, [], {}, 'doctor-scream-seed');
      const actor = currentPlayer(before) as number;
      const victim = (actor + 1) % 3;
      before.phase = 'phase_4_actions';
      before.players[actor].thalers = 20;
      before.electorates.trier.aristocratSpaces[2] = { id: 'victim', player: victim, age, side: 'baron' } as never;
      const after = applyEngineMove(structuredClone(before), {
        type: 'buy_action_card',
        cardId: 'doctor',
        targetData: { electorate: 'trier', spaceIndex: 2 }
      }, actor);
      return describeLiveTransition(before, after)?.sound;
    };
    assert.equal(soundFor(45), 'scream');
    assert.notEqual(soundFor(35), 'scream');
  });
});

describe('Locale catalog parity', () => {
  it('keeps all 19 JSON locale catalogs in sync with viewer/src/locales/en.ts', () => {
    const enKeys = Object.keys(EN_MESSAGES).sort();
    const localesDir = path.resolve(import.meta.dirname, '../public/locales');
    const placeholderRe = /\{[a-zA-Z0-9_]+\}/g;

    for (const locale of SUPPORTED_LOCALES) {
      if (locale === 'en') continue;
      const filePath = path.join(localesDir, `${locale}.json`);
      const catalog = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, string>;
      const keys = Object.keys(catalog).sort();
      const missing = enKeys.filter((k) => !(k in catalog));
      const extra = keys.filter((k) => !(k in EN_MESSAGES));
      assert.deepEqual(missing, [], `${locale}.json is missing keys: ${missing.slice(0, 5).join(', ')}`);
      assert.deepEqual(extra, [], `${locale}.json has extra keys: ${extra.slice(0, 5).join(', ')}`);

      for (const key of enKeys) {
        const val = catalog[key];
        assert.equal(typeof val, 'string', `${locale}.json[${key}] must be string`);
        assert.ok(val.trim().length > 0, `${locale}.json[${key}] must not be empty`);
        const enPlaceholders = ((EN_MESSAGES as Record<string, string>)[key].match(placeholderRe) ?? []).sort();
        const locPlaceholders = (val.match(placeholderRe) ?? []).sort();
        assert.deepEqual(
          locPlaceholders,
          enPlaceholders,
          `${locale}.json[${key}] placeholder mismatch`
        );
      }
    }
  });
});
