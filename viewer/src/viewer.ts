import { registerViewer } from '@boardgamers/protocol/viewer';
import { canEnterSpace } from '../../engine/src/pushing.js';
import { BoardRenderer, type BoardTargetCallback, type SpaceSelectionTarget } from './board.js';
import { ActionsComponent } from './components/actions.js';
import { DialogsComponent } from './components/dialogs.js';
import { HeaderComponent } from './components/header.js';
import { LogComponent } from './components/log.js';
import { PlayersComponent } from './components/players.js';
import { ELECTORATE_SHORT_NAMES } from './constants.js';
import { getElectorateRegions } from './regions.js';
import type { Aristocrat, ElectorateId, GameData, Knight, Move } from './types.js';
import './styles.css';

// Delay between visible token updates during Phase II aging.
const AGING_TOKEN_REFRESH_DELAY_MS = 500;

export const viewer = registerViewer<GameData, Move>(
  'inTheShadowOfTheEmperor',
  ({ target, move: sendMove }) => {
    // Top-level DOM structure
    const appEl = document.createElement('div');
    appEl.className = 'itsote-app';

    // Action guidance panel, shown when an action needs a board target
    const bannerEl = document.createElement('div');
    bannerEl.className = 'target-banner';
    bannerEl.style.display = 'none';

    // Header Area
    const headerEl = document.createElement('header');
    headerEl.className = 'app-header';

    // Main layout container
    const mainEl = document.createElement('main');
    mainEl.className = 'app-main-layout';

    // Left Column: Board Area & Noble Dynasties
    const boardCol = document.createElement('div');
    boardCol.className = 'board-column';

    const boardContainer = document.createElement('div');
    boardContainer.className = 'board-mount';

    const playersEl = document.createElement('section');
    playersEl.className = 'section-players';

    boardCol.append(boardContainer, playersEl);

    // Right Column: Actions & Chronicle
    const controlCol = document.createElement('div');
    controlCol.className = 'control-column';

    const actionsEl = document.createElement('section');
    actionsEl.className = 'section-actions';

    const logEl = document.createElement('section');
    logEl.className = 'section-log';

    controlCol.append(bannerEl, actionsEl, logEl);
    mainEl.append(boardCol, controlCol);

    // Modal Overlay
    const overlayEl = document.createElement('div');
    overlayEl.className = 'modal-overlay';
    overlayEl.style.display = 'none';

    appEl.append(headerEl, mainEl, overlayEl);
    target.appendChild(appEl);

    // State & Component Instances
    let currentState: GameData | undefined;
    let receivedState: GameData | undefined;
    let agingAnimationId = 0;
    let currentSeat: number | undefined;
    let pendingBoardTargetCallback: BoardTargetCallback | null = null;

    const boardRenderer = new BoardRenderer(boardContainer);
    const headerComp = new HeaderComponent(headerEl);
    const playersComp = new PlayersComponent(playersEl);
    const logComp = new LogComponent(logEl);

    const dialogsComp = new DialogsComponent(overlayEl, bannerEl, (move) => {
      cancelBoardTargeting();
      sendMove(move);
    });

    const actionsComp = new ActionsComponent(actionsEl, {
      onSendMove: (move) => {
        cancelBoardTargeting();
        sendMove(move);
      },
      onRequestConfirmation: (title, message, onConfirm, options) => {
        dialogsComp.showConfirmation(title, message, onConfirm, options);
      },
      onRequestBoardTarget: (prompt, mode, callback) => {
        setupBoardTargeting(prompt, mode, callback);
      },
      onShowActionPrompt: (prompt) => {
        dialogsComp.showActionPrompt(prompt);
      },
      onCancelTargetMode: () => {
        cancelBoardTargeting(true);
      }
    });

    dialogsComp.setCancelCallback(() => {
      cancelBoardTargeting(true);
    });

    function cancelBoardTargeting(restoreActionPrompt = false): void {
      pendingBoardTargetCallback = null;
      boardRenderer.clearSelectableSpaces();
      if (restoreActionPrompt && currentState) {
        const activePlayer = currentState.players[currentState.activePlayerIndex];
        const canSelectAction = currentState.phase === 'phase_4_actions'
          && (currentSeat === undefined || currentSeat === currentState.activePlayerIndex)
          && !activePlayer?.hasPassedActionPhase
          && !currentState.pendingDecision;
        if (canSelectAction) {
          dialogsComp.showActionPrompt('Select a card to take an action.');
          return;
        }
      }
      dialogsComp.hideTargetBanner();
    }

    function setupBoardTargeting(
      prompt: string,
      mode: string,
      callback: BoardTargetCallback
    ): void {
      if (!currentState) return;
      pendingBoardTargetCallback = callback;
      const targets = getValidTargetsForMode(currentState, mode, currentSeat);
      const canCancel = !mode.startsWith('elector_candidates_')
        && mode !== 'empty_city'
        && mode !== 'emperor_successor_noble'
        && mode !== 'dethroned_emperor'
        && currentState.pendingDecision?.type !== 'place_son';
      if (targets.length === 0) {
        dialogsComp.showTargetBanner(`${prompt} (No eligible spaces or targets found)`, canCancel);
      } else {
        dialogsComp.showTargetBanner(prompt, canCancel);
      }
      boardRenderer.setSelectableSpaces(targets, (selected) => {
        const cb = pendingBoardTargetCallback;
        cancelBoardTargeting();
        if (cb) {
          cb({
            electorate: selected.electorateId,
            spaceIndex: selected.spaceIndex,
            spaceType: selected.spaceType,
            isElectorSlot: selected.spaceType === 'elector',
            isEmperor: selected.spaceType === 'throne'
          });
        }
      });
    }

    function checkAutomaticPendingDecisions(data: GameData): void {
      const decision = data.pendingDecision;
      if (!decision) return;

      const isMyTurn = currentSeat === undefined || decision.activePlayers.includes(currentSeat);
      if (!isMyTurn) return;

      if (decision.type === 'emperor_succession_choice') {
        setupBoardTargeting(
          'Choose one of your highlighted aristocrats to take the throne (electors cannot be chosen)',
          'emperor_successor_noble',
          (targetData) => {
            sendMove({
              type: 'select_emperor_successor',
              electorate: targetData.electorate as ElectorateId,
              spaceIndex: targetData.spaceIndex,
              grayEminence: targetData.spaceType === 'privilege'
            });
          }
        );
        return;
      }

      if (decision.type === 'dethroned_emperor_choice') {
        const noble = decision.data?.noble as Aristocrat | undefined;
        const nobleStatus = noble ? `${noble.age}-year-old ${noble.side === 'couple' ? 'married Couple' : 'Baron'}` : 'former Emperor';
        setupBoardTargeting(
          `Choose an electorate and space for your ${nobleStatus} former Emperor to move to`,
          'dethroned_emperor',
          (targetData) => sendMove({
            type: 'place_dethroned_emperor',
            electorate: targetData.electorate as ElectorateId,
            spaceIndex: targetData.spaceIndex as number
          })
        );
        return;
      }

      // 0. Highlight electorate during tie-break so Emperor can inspect the board
      if (decision.type === 'tie_break') {
        const eId = decision.data?.electorate as ElectorateId;
        const eGroup = getElectorateRegions(eId);
        const targets: SpaceSelectionTarget[] = [];
        if (eGroup.elector) {
          targets.push({ id: eGroup.elector.id, electorateId: eId, spaceType: 'elector' });
        }
        for (const a of eGroup.aristocrats) {
          targets.push({ id: a.id, electorateId: eId, spaceType: 'aristocrat' });
        }
        boardRenderer.setSelectableSpaces(targets, () => {
          // Keep highlight visible while Emperor reviews board
        });
      }

      // 1. Place Son (Phase III)
      if (decision.type === 'place_son') {
        setupBoardTargeting(
          'Phase III: Select an open aristocrat space to place your Son (Baron, Age 15)',
          'empty_aristocrat',
          (targetData) => {
            sendMove({
              type: 'place_son',
              electorate: targetData.electorate as ElectorateId,
              spaceIndex: targetData.spaceIndex as number
            });
          }
        );
      }

      // 2. Propose Marriage target Baron (Phase III)
      if (decision.type === 'marriage_offer' && decision.data?.step !== 'respond') {
        setupBoardTargeting(
          'Phase III: Click an opponent Baron on the board to propose marriage, or choose in the side panel',
          'opponent_baron',
          (targetData) => {
            const eId = targetData.electorate as ElectorateId;
            const idx = targetData.spaceIndex as number;
            const piece = currentState?.electorates[eId]?.aristocratSpaces[idx] as Aristocrat;
            if (piece) {
              sendMove({
                type: 'propose_marriage',
                targetPlayer: piece.player,
                electorate: eId,
                spaceIndex: idx
              });
            }
          }
        );
      }

      // 3. Elector choice (Phase V)
      if (decision.type === 'elector_choice') {
        const eId = decision.data?.electorate as ElectorateId;
        setupBoardTargeting(
          `Phase V: Select which of your nobles becomes Elector of ${ELECTORATE_SHORT_NAMES[eId] || eId}`,
          `elector_candidates_${eId}`,
          (targetData) => {
            sendMove({
              type: 'select_elector',
              electorate: eId,
              spaceIndex: targetData.spaceType === 'privilege' ? -1 : targetData.spaceIndex as number
            });
          }
        );
      }

      // 4. Vacated elector placement (Phase V)
      if (decision.type === 'place_vacated_elector') {
        const eId = decision.data?.electorate as ElectorateId;
        setupBoardTargeting(
          `Phase V: Select an empty aristocrat space in ${ELECTORATE_SHORT_NAMES[eId] || eId} for your vacated noble`,
          `empty_aristocrat_in_${eId}`,
          (targetData) => {
            sendMove({
              type: 'place_vacated_elector',
              electorate: eId,
              spaceIndex: targetData.spaceIndex as number
            });
          }
        );
      }

      if (decision.type === 'gray_eminence_choice') {
        setupBoardTargeting(
          'Gray Eminence: Choose an open electorate for your age 45 Baron (+1 power point)',
          'gray_eminence_electorate',
          (targetData) => sendMove({ type: 'place_gray_eminence', electorate: targetData.electorate as ElectorateId })
        );
      }

      // 5. Select new emperor noble (Phase VI)
      if (decision.type === 'emperor_noble_choice') {
        setupBoardTargeting(
          'Phase VI: Select one of your nobles from the board to sit on the Imperial Throne',
          'own_noble',
          (targetData) => {
            sendMove({
              type: 'select_new_emperor_noble',
              electorate: targetData.electorate as ElectorateId,
              spaceIndex: targetData.spaceIndex,
              grayEminence: targetData.spaceType === 'privilege'
            });
          }
        );
      }

      // 6. Emperor Action: place city (Phase VII)
      if (decision.type === 'emperor_city_choice' && decision.data?.action === 'place_empire_city') {
        setupBoardTargeting(
          'Phase VII: Imperial City — Select an empty city space on the board',
          'empty_city',
          (targetData) => {
            sendMove({
              type: 'emperor_place_city',
              electorate: targetData.electorate as ElectorateId,
              spaceIndex: targetData.spaceIndex as number
            });
          }
        );
      }

      // 7. Emperor Action: move city (Phase VII, round 3)
      if (decision.type === 'emperor_city_choice' && decision.data?.action === 'move_empire_city') {
        setupBoardTargeting(
          'Phase VII: Imperial City (Step 1/2) — Select an Imperial City to move',
          'empire_city',
          (fromData) => {
            setupBoardTargeting(
              'Phase VII: Imperial City (Step 2/2) — Select empty destination city space',
              'empty_city',
              (toData) => {
                sendMove({
                  type: 'emperor_move_city',
                  from: {
                    electorate: fromData.electorate as ElectorateId,
                    spaceIndex: fromData.spaceIndex as number
                  },
                  to: {
                    electorate: toData.electorate as ElectorateId,
                    spaceIndex: toData.spaceIndex as number
                  }
                });
              }
            );
          }
        );
      }
    }

    function renderAll(): void {
      if (!currentState) return;
      if (currentState.phase === 'manual_setup') {
        const step = currentState.setupStep ?? 0;
        if (step === -1) {
          const playerName = currentState.players[currentState.activePlayerIndex]?.name ?? 'The Emperor';
          setupBoardTargeting(`Manual setup — ${playerName}, place an Empire City on an empty city space.`, 'empty_city', (target) => {
            sendMove({ type: 'emperor_place_city', electorate: target.electorate as ElectorateId, spaceIndex: target.spaceIndex as number });
          });
        } else {
          const isElector = step === 0;
          const isKnight = step === 4;
          const setupMode = isElector ? 'setup_elector' : isKnight ? 'empty_knight_target' : 'empty_aristocrat';
          const labels = [
            'place a Baron aged 45 on an empty elector space',
            'place a Couple aged 35 on an empty aristocrat space',
            'place a Baron aged 25 on an empty aristocrat space',
            'place a Couple aged 15 on an empty aristocrat space',
            'place a knight on an empty aristocrat or castle space'
          ];
          const playerName = currentState.players[currentState.activePlayerIndex]?.name ?? `Player ${currentState.activePlayerIndex + 1}`;
          setupBoardTargeting(`Manual setup · Round ${step + 1} of 5 — ${playerName}, ${labels[step]}. Click a highlighted empty space on the board.`, setupMode, (target) => {
            sendMove({ type: 'setup_place_noble', electorate: target.electorate as ElectorateId, spaceType: target.spaceType as 'elector' | 'aristocrat' | 'castle', spaceIndex: target.spaceIndex as number });
          });
        }
      }
      const activePlayer = currentState.players[currentState.activePlayerIndex];
      const canSelectAction = currentState.phase === 'phase_4_actions'
        && (currentSeat === undefined || currentSeat === currentState.activePlayerIndex)
        && !activePlayer?.hasPassedActionPhase
        && !currentState.pendingDecision;
      if (canSelectAction) {
        dialogsComp.showActionPrompt('Select a card to take an action.');
      } else if (currentState.phase !== 'manual_setup') {
        dialogsComp.hideTargetBanner();
      }
      headerComp.render(currentState, currentSeat);
      playersComp.render(currentState, currentSeat);
      actionsComp.render(currentState, currentSeat);
      logComp.render(currentState);
      boardRenderer.render(currentState);
      dialogsComp.renderDecision(currentState, currentSeat);
      checkAutomaticPendingDecisions(currentState);
    }

    return {
      onState(state: GameData) {
        const previousState = receivedState;
        receivedState = structuredClone(state);
        const agingLocations: ((display: GameData, source: GameData) => void)[] = [];
        // The log only grows, so entries past the previous length are new.
        const agingRan = previousState && state.log.length > previousState.log.length && state.log
          .slice(previousState.log.length)
          .some(item => item.phase === 'phase_2_aging');
        if (previousState && agingRan) {
          const changed = (before: unknown, after: unknown) => JSON.stringify(before) !== JSON.stringify(after);
          if (changed(previousState.emperorNoble, state.emperorNoble)) {
            agingLocations.push((display, source) => { display.emperorNoble = structuredClone(source.emperorNoble); });
          }
          for (const id of Object.keys(state.electorates) as ElectorateId[]) {
            const before = previousState.electorates[id];
            const after = state.electorates[id];
            if (!before || !after) continue;
            if (changed(before.elector, after.elector)) agingLocations.push((display, source) => { display.electorates[id].elector = structuredClone(source.electorates[id].elector); });
            if (changed(before.grayEminence, after.grayEminence)) agingLocations.push((display, source) => { display.electorates[id].grayEminence = structuredClone(source.electorates[id].grayEminence); });
            for (let index = 0; index < after.aristocratSpaces.length; index++) {
              if (changed(before.aristocratSpaces[index], after.aristocratSpaces[index])) {
                agingLocations.push((display, source) => { display.electorates[id].aristocratSpaces[index] = structuredClone(source.electorates[id].aristocratSpaces[index]); });
              }
            }
          }
        }
        const animationId = ++agingAnimationId;
        const displayState = agingLocations.length ? structuredClone(previousState!) : state;
        currentState = displayState;
        cancelBoardTargeting();
        renderAll();
        if (agingLocations.length) {
          void (async () => {
            for (const refreshLocation of agingLocations) {
              await new Promise(resolve => setTimeout(resolve, AGING_TOKEN_REFRESH_DELAY_MS));
              if (animationId !== agingAnimationId) return;
              refreshLocation(displayState, state);
              currentState = displayState;
              renderAll();
            }
            if (animationId === agingAnimationId) {
              currentState = state;
              renderAll();
            }
          })();
        }
      },
      onPlayer({ index }) {
        currentSeat = index;
        renderAll();
      },
      destroy() {
        appEl.remove();
      }
    };
  }
);

// ==========================================
// Target Resolution Helper
// ==========================================

export function getValidTargetsForMode(
  data: GameData,
  mode: string,
  viewerSeat?: number
): SpaceSelectionTarget[] {
  const result: SpaceSelectionTarget[] = [];
  const decisionPlayer = (mode.startsWith('elector_candidates_') && data.pendingDecision?.type === 'elector_choice')
    || (mode === 'dethroned_emperor' && data.pendingDecision?.type === 'dethroned_emperor_choice')
    ? data.pendingDecision.activePlayers[0]
    : undefined;
  const activeP = decisionPlayer ?? (viewerSeat !== undefined ? viewerSeat : data.activePlayerIndex);

  for (const [eId, electorate] of Object.entries(data.electorates) as [ElectorateId, GameData['electorates'][ElectorateId]][]) {
    if (electorate.isClosed) continue;

    if (mode === 'setup_elector' && data.players[activeP]?.id !== data.emperorPlayer && !electorate.elector) {
      result.push({ id: `${eId}-elector`, electorateId: eId, spaceType: 'elector', spaceIndex: 0 });
    }
    if (mode === 'setup_aristocrat') {
      electorate.aristocratSpaces.forEach((piece, idx) => { if (piece === null) result.push({ id: `${eId}-aristocrat-${idx + 1}`, electorateId: eId, spaceType: 'aristocrat', spaceIndex: idx }); });
    }

    if (mode === 'gray_eminence_electorate' && !electorate.grayEminence) {
      result.push({ id: `${eId}-privilege`, electorateId: eId, spaceType: 'privilege' });
    }

    // 1. Destination Aristocrat Spaces (Permit, Son, Rhein, Move)
    // An aristocrat can only push away a knight if there is NO empty space in that electorate!
    if (mode === 'empty_aristocrat' || mode.startsWith('empty_aristocrat_except_')) {
      const excludedElectorate = mode.startsWith('empty_aristocrat_except_')
        ? mode.replace('empty_aristocrat_except_', '')
        : null;

      if (!excludedElectorate || eId !== excludedElectorate) {
        electorate.aristocratSpaces.forEach((_, idx) => {
          if (canEnterSpace(data, electorate, idx, { player: activeP, side: 'baron' })) {
            result.push({
              id: `${eId}-aristocrat-${idx + 1}`,
              electorateId: eId,
              spaceType: 'aristocrat',
              spaceIndex: idx
            });
          }
        });
      }
    }

    if (mode === 'dethroned_emperor') {
      electorate.aristocratSpaces.forEach((_, spaceIndex) => {
        if (canEnterSpace(data, electorate, spaceIndex, { player: activeP, side: 'baron' })) {
          result.push({
            id: `${eId}-aristocrat-${spaceIndex + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex
          });
        }
      });
    }

    // Specific electorate empty aristocrat
    if (mode.startsWith('empty_aristocrat_in_')) {
      const targetE = mode.replace('empty_aristocrat_in_', '');
      if (eId === targetE) {
        electorate.aristocratSpaces.forEach((piece, idx) => {
          if (piece === null) {
            result.push({
              id: `${eId}-aristocrat-${idx + 1}`,
              electorateId: eId,
              spaceType: 'aristocrat',
              spaceIndex: idx
            });
          }
        });
      }
    }

    // 2. Empty City Spaces (Ordinance, Emperor Action)
    if (mode === 'empty_city') {
      electorate.citySpaces.forEach((city, idx) => {
        if (city === null) {
          result.push({
            id: `${eId}-city-${idx + 1}`,
            electorateId: eId,
            spaceType: 'city',
            spaceIndex: idx
          });
        }
      });
    }

    // 3. Knight Placement Targets (Empty aristocrat or empty castle)
    if (mode === 'empty_knight_target') {
      electorate.aristocratSpaces.forEach((piece, idx) => {
        // Nothing is pushed during setup.
        if (piece === null || (data.phase !== 'manual_setup' && canEnterSpace(data, electorate, idx, { player: activeP }))) {
          result.push({
            id: `${eId}-aristocrat-${idx + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex: idx
          });
        }
      });
      electorate.castleSpaces.forEach((piece, idx) => {
        if (piece === null) {
          result.push({
            id: `${eId}-castle-${idx + 1}`,
            electorateId: eId,
            spaceType: 'castle',
            spaceIndex: idx
          });
        }
      });
    }

    // 3a. Source Knights (Knight card: Move)
    if (mode === 'own_knight') {
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece && !('side' in piece) && piece.player === activeP) {
          result.push({
            id: `${eId}-aristocrat-${idx + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex: idx
          });
        }
      });
      electorate.castleSpaces.forEach((piece, idx) => {
        if (piece?.player === activeP) {
          result.push({
            id: `${eId}-castle-${idx + 1}`,
            electorateId: eId,
            spaceType: 'castle',
            spaceIndex: idx
          });
        }
      });
    }

    // 4. Doctor Targets (Doctor card or Köln privilege):
    // Can target:
    // - Any opponent noble (any age, e.g. 15 -> 25)
    // - Own noble ONLY IF age > 15 (cannot heal own 15-year-old noble)
    if (mode === 'doctor' || mode === 'noble_any') {
      if (electorate.elector) {
        const isOwn15 = electorate.elector.player === activeP && electorate.elector.age <= 15;
        if (!isOwn15) {
          result.push({
            id: `${eId}-elector`,
            electorateId: eId,
            spaceType: 'elector'
          });
        }
      }
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece && 'side' in piece) {
          const noble = piece as Aristocrat;
          const isOwn15 = noble.player === activeP && noble.age <= 15;
          if (!isOwn15) {
            result.push({
              id: `${eId}-aristocrat-${idx + 1}`,
              electorateId: eId,
              spaceType: 'aristocrat',
              spaceIndex: idx
            });
          }
        }
      });
    }

    // 5. Own Nobles (Move, New Emperor)
    if (mode === 'own_noble' || mode === 'emperor_successor_noble') {
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece && 'side' in piece && (piece as Aristocrat).player === activeP) {
          result.push({
            id: `${eId}-aristocrat-${idx + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex: idx
          });
        }
      });
      if (electorate.grayEminence?.player === activeP) {
        result.push({ id: `${eId}-privilege`, electorateId: eId, spaceType: 'privilege' });
      }
    }

    // 6. Own Barons (Foreign King's Daughter), including the Emperor on the throne
    if (mode === 'own_baron') {
      if (electorate.category === 'secular' && electorate.elector?.player === activeP && electorate.elector.side === 'baron') {
        result.push({
          id: `${eId}-elector`,
          electorateId: eId,
          spaceType: 'elector'
        });
      }
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece && 'side' in piece && (piece as Aristocrat).player === activeP && (piece as Aristocrat).side === 'baron') {
          result.push({
            id: `${eId}-aristocrat-${idx + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex: idx
          });
        }
      });
    }

    // 7. Opponent Barons (Marriage proposal)
    if (mode === 'opponent_baron') {
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece && 'side' in piece && (piece as Aristocrat).player !== activeP && (piece as Aristocrat).side === 'baron') {
          result.push({
            id: `${eId}-aristocrat-${idx + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex: idx
          });
        }
      });
    }

    // 8. Own Knights on Aristocrat Space (Promotion)
    if (mode === 'own_knight_aristocrat') {
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (piece && !('side' in piece) && (piece as Knight).player === activeP) {
          result.push({
            id: `${eId}-aristocrat-${idx + 1}`,
            electorateId: eId,
            spaceType: 'aristocrat',
            spaceIndex: idx
          });
        }
      });
    }

    // 9. Existing Empire City (Emperor action move)
    if (mode === 'empire_city') {
      electorate.citySpaces.forEach((city, idx) => {
        if (city && city.player === 'empire') {
          result.push({
            id: `${eId}-city-${idx + 1}`,
            electorateId: eId,
            spaceType: 'city',
            spaceIndex: idx
          });
        }
      });
    }

    // 10. Elector candidates in electorate
    if (mode.startsWith('elector_candidates_')) {
      const targetE = mode.replace('elector_candidates_', '');
      if (eId === targetE) {
        electorate.aristocratSpaces.forEach((piece, idx) => {
          if (piece && 'side' in piece && (piece as Aristocrat).player === activeP
            && (electorate.category !== 'spiritual' || piece.side === 'baron')) {
            result.push({
              id: `${eId}-aristocrat-${idx + 1}`,
              electorateId: eId,
              spaceType: 'aristocrat',
              spaceIndex: idx
            });
          }
        });
        if (electorate.grayEminence?.player === activeP
          && (electorate.category !== 'spiritual' || electorate.grayEminence.side === 'baron')) {
          result.push({ id: `${eId}-privilege`, electorateId: eId, spaceType: 'privilege', spaceIndex: -1 });
        }
      }
    }
  }

  if (mode === 'own_baron' && data.emperorNoble?.player === activeP && data.emperorNoble.side === 'baron') {
    result.push({ id: 'throne', spaceType: 'throne' });
  }

  if ((mode === 'doctor' || mode === 'noble_any') && data.emperorNoble) {
    const emperorNoble = data.emperorNoble;
    const isOwn15 = emperorNoble.player === activeP && emperorNoble.age <= 15;
    if (!isOwn15) {
      result.push({ id: 'throne', spaceType: 'throne' });
    }
  }

  return result;
}
