import type { PlayerAppearance } from '@boardgamers/protocol';
import { logLength, replay } from '../../engine/src/index.js';
import { getValidTargetsForMode, type SpaceSelectionTarget } from '../../engine/src/targets.js';
import { getPlayerHex, resolveEffectiveBgsAppearance, type ViewerRenderContext } from './appearance.js';
import { GameAudio } from './audio.js';
import { BoardRenderer, type BoardTargetCallback } from './board.js';
import { getContextActionsForRegion } from './board-context-actions.js';
import { ActionsComponent } from './components/actions.js';
import { DialogsComponent } from './components/dialogs.js';
import { HeaderComponent } from './components/header.js';
import { LogComponent } from './components/log.js';
import { PlayersComponent } from './components/players.js';
import { formatLogMessage } from './components/log.js';
import { getElectorateShortName } from './constants.js';
import { applyLocaleAttributes, setLocale, t } from './i18n.js';
import type { MessageKey } from './locales/en.js';
import {
  buildRecapFrames,
  describeLiveTransition,
  findSinceLastTurnRange,
  type RecapFrame
} from './recap.js';
import { getElectorateRegions } from './regions.js';
import type { Aristocrat, ElectorateId, GameData, Move } from './types.js';

const TOAST_AUTO_DISMISS_MS = 6000;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch]!);
}

export interface GameUICallbacks {
  target: Element;
  onMove: (move: Move) => void;
  setReplayInfo?: (info: { start: number; current: number; end: number }) => void;
  openChat?: () => void;
  onUndo?: () => void;
  openPlayer?: (seat: number) => void;
  hoverPlayer?: (seat: number, rect: { x: number; y: number; width: number; height: number }) => void;
  leavePlayer?: () => void;
  animateAging?: boolean;
  tutorialMode?: boolean;
}

export interface GameUIHandle {
  appEl: HTMLDivElement;
  tutorialSlot: HTMLDivElement;
  onState: (state: GameData) => void;
  onPlayer: (payload: { index?: number }) => void;
  onAvatars: (urls: string[]) => void;
  onTheme: (payload: { dark: boolean }) => void;
  onChatUnread: (count: number) => void;
  onPreferences: (preferences: Record<string, unknown> & { bgs?: PlayerAppearance }) => void;
  onReplayStart: () => void;
  onReplayTo: (index: number) => void;
  onReplayEnd: () => void;
  onMoveResult: (result: { ok: boolean; error?: string }) => void;
  onUndoAvailable: (available: boolean) => void;
  onUndoState: (state: { available: boolean; expiresAt?: number | null }) => void;
  setTutorialReadOnly: (readOnly: boolean) => void;
  refreshLocale: () => void;
  render: () => void;
  destroy: () => void;
}

export function mountGameUI({
  target,
  onMove: sendMove,
  setReplayInfo = () => {},
  openChat = () => {},
  onUndo = () => {},
  openPlayer = () => {},
  hoverPlayer = () => {},
  leavePlayer = () => {},
  animateAging = true,
  tutorialMode = false
}: GameUICallbacks): GameUIHandle {
  // Top-level DOM structure
  const appEl = document.createElement('div');
  appEl.className = tutorialMode ? 'itsote-app itsote-tutorial' : 'itsote-app';
  appEl.dataset.theme = 'dark';
  appEl.dataset.colorBlind = 'false';
  applyLocaleAttributes(appEl);

  // Inline non-blocking error toast
  const toastEl = document.createElement('div');
  toastEl.className = 'itsote-toast';
  toastEl.setAttribute('role', 'alert');
  toastEl.setAttribute('aria-live', 'assertive');
  toastEl.style.display = 'none';

  // Tutorial guide slot (empty and hidden in regular games)
  const tutorialSlot = document.createElement('div');
  tutorialSlot.className = 'tutorial-slot';

  // Action guidance panel, shown when an action needs a board target
  const bannerEl = document.createElement('div');
  bannerEl.className = 'target-banner';
  bannerEl.style.display = 'none';

  // Header Area
  const headerEl = document.createElement('header');
  headerEl.className = 'app-header';
  headerEl.dataset.tutorial = 'header';

  // Main layout container
  const mainEl = document.createElement('main');
  mainEl.className = 'app-main-layout';

  // Left Column: Board Area & Noble Dynasties
  const boardCol = document.createElement('div');
  boardCol.className = 'board-column';

  const recapBarEl = document.createElement('section');
  recapBarEl.className = 'recap-bar';
  recapBarEl.setAttribute('aria-label', t('recap.button'));
  recapBarEl.hidden = true;

  const boardContainer = document.createElement('div');
  boardContainer.className = 'board-mount';
  boardContainer.dataset.tutorial = 'board';

  const playersEl = document.createElement('section');
  playersEl.className = 'section-players';
  playersEl.dataset.tutorial = 'players';

  boardCol.append(recapBarEl, boardContainer, playersEl);

  // Right Column: Tutorial Guide, Action Guidance, Actions & Chronicle
  const controlCol = document.createElement('div');
  controlCol.className = 'control-column';

  const actionsEl = document.createElement('section');
  actionsEl.className = 'section-actions';
  actionsEl.dataset.tutorial = 'actions';

  const logEl = document.createElement('section');
  logEl.className = 'section-log';
  logEl.dataset.tutorial = 'log';

  controlCol.append(tutorialSlot, bannerEl, actionsEl, logEl);
  mainEl.append(boardCol, controlCol);

  // Modal Overlay
  const overlayEl = document.createElement('div');
  overlayEl.className = 'modal-overlay';
  overlayEl.style.display = 'none';

  appEl.append(headerEl, toastEl, mainEl, overlayEl);
  target.appendChild(appEl);

  // State & Component Instances
  let currentState: GameData | undefined;
  let liveState: GameData | undefined;
  let liveStateJson: string | undefined;
  let agingAnimationId = 0;
  let currentSeat: number | undefined;
  let pendingBoardTargetCallback: BoardTargetCallback | null = null;

  // Protocol appearance, undo & replay state
  let avatars: string[] = [];
  let colorBlind = false;
  let bgsAppearance: PlayerAppearance | undefined;
  let preferredPlayerColors: (string | null)[] | undefined;
  let platformChat = false;
  let chatUnreadCount = 0;
  let analysisMode = tutorialMode;
  let soundEnabled = true;
  let replayActive = false;
  let replayIndex = 0;
  let tutorialReadOnly = false;
  let toastTimer: number | undefined;
  let platformUndoAvailable = false;
  let platformUndoExpiresAt: number | null = null;
  let undoPending = false;
  let undoCountdownTimer: number | undefined;

  // Audio & Play-by-Play Recap state
  const audio = new GameAudio();
  audio.setEnabled(!analysisMode && soundEnabled);
  let recapActive = false;
  let recapFrames: RecapFrame[] = [];
  let recapIndex = 0;
  let recapPlaying = false;
  let recapPlayTimer: number | undefined;

  function seenStorageKey(data: GameData): string | null {
    if (tutorialMode || analysisMode || !data.seed) return null;
    const seatKey = currentSeat !== undefined ? String(currentSeat) : 'spec';
    return `itsote:seen:${data.seed}:${seatKey}`;
  }

  function readSeenCursor(data: GameData): number | null {
    const key = seenStorageKey(data);
    if (!key) return null;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw === null) return null;
      const n = Number(raw);
      return Number.isInteger(n) && n >= 0 ? n : null;
    } catch {
      return null;
    }
  }

  function writeSeenCursor(data: GameData, cursor: number): void {
    const key = seenStorageKey(data);
    if (!key) return;
    try {
      window.localStorage.setItem(key, String(Math.max(0, Math.floor(cursor))));
    } catch {
      // Ignore storage errors
    }
  }

  function getRecapAvailability(): { available: boolean; unreadCount: number } {
    if (tutorialMode || replayActive || analysisMode || !liveState) {
      return { available: false, unreadCount: 0 };
    }
    const range = findSinceLastTurnRange(liveState, currentSeat);
    if (!range) return { available: false, unreadCount: 0 };
    const seen = readSeenCursor(liveState);
    const totalLen = logLength(liveState);
    const unreadCount =
      seen !== null && seen < totalLen
        ? Math.max(0, totalLen - Math.max(seen, range.startIndex))
        : 0;
    return { available: true, unreadCount };
  }

  function stopRecapAutoplay(): void {
    recapPlaying = false;
    if (recapPlayTimer !== undefined) {
      window.clearTimeout(recapPlayTimer);
      recapPlayTimer = undefined;
    }
  }

  function scheduleRecapNext(): void {
    if (recapPlayTimer !== undefined) {
      window.clearTimeout(recapPlayTimer);
      recapPlayTimer = undefined;
    }
    if (!recapActive || !recapPlaying) return;
    const frame = recapFrames[recapIndex];
    const delay = frame?.isPhaseEvent
      ? Math.max(3000, Math.min(5000, frame.lines.length * 1100 + 1200))
      : 2400;
    recapPlayTimer = window.setTimeout(() => {
      recapPlayTimer = undefined;
      if (!recapActive || !recapPlaying) return;
      if (recapIndex < recapFrames.length - 1) {
        goToRecapStep(recapIndex + 1, true);
      } else {
        stopRecapAutoplay();
        renderRecapBar();
      }
    }, delay);
  }

  function renderRecapBar(): void {
    if (!recapActive || recapFrames.length === 0) {
      recapBarEl.hidden = true;
      recapBarEl.innerHTML = '';
      return;
    }
    const frame = recapFrames[recapIndex];
    const atStart = recapIndex === 0;
    const atEnd = recapIndex >= recapFrames.length - 1;
    const effectiveBgs = resolveEffectiveBgsAppearance(frame.state, bgsAppearance, preferredPlayerColors, currentSeat);
    const playerHex =
      frame.player !== undefined ? getPlayerHex(frame.state, frame.player, effectiveBgs) : undefined;
    const accent = playerHex ? ` style="border-inline-start-color: ${playerHex};"` : '';
    const dot = playerHex
      ? `<span class="recap-dot" style="background: ${playerHex};"></span>`
      : '';
    const linesHtml = frame.lines
      .slice(0, 5)
      .map((line) => `<li>${formatLogMessage(line)}</li>`)
      .join('');

    recapBarEl.hidden = false;
    recapBarEl.innerHTML = `
      <div class="recap-card"${accent}>
        <div class="recap-top">
          <div class="recap-heading">
            <span class="recap-icon" aria-hidden="true">${frame.icon}</span>
            ${dot}
            <strong class="recap-title">${escapeHtml(frame.title)}</strong>
            <span class="recap-counter">${escapeHtml(t('recap.stepCounter', { current: recapIndex + 1, total: recapFrames.length }))}</span>
          </div>
          <div class="recap-controls">
            <button type="button" class="btn btn-sm btn-outline-primary" data-recap-prev ${atStart ? 'disabled' : ''}>◀ ${escapeHtml(t('recap.back'))}</button>
            <button type="button" class="btn btn-sm btn-outline-primary" data-recap-play>${recapPlaying ? `⏸ ${escapeHtml(t('recap.pause'))}` : atEnd ? `↻ ${escapeHtml(t('recap.replay'))}` : `▶ ${escapeHtml(t('recap.play'))}`}</button>
            <button type="button" class="btn btn-sm btn-primary" data-recap-next ${atEnd ? 'disabled' : ''}>${escapeHtml(t('recap.next'))} ▶</button>
            <button type="button" class="btn btn-sm btn-warning" data-recap-exit>${escapeHtml(t('recap.done'))}</button>
          </div>
        </div>
        <ul class="recap-lines">${linesHtml}</ul>
      </div>
    `;

    recapBarEl.querySelector('[data-recap-prev]')?.addEventListener('click', () => {
      stopRecapAutoplay();
      if (recapIndex > 0) goToRecapStep(recapIndex - 1, false);
    });
    recapBarEl.querySelector('[data-recap-next]')?.addEventListener('click', () => {
      stopRecapAutoplay();
      if (recapIndex < recapFrames.length - 1) goToRecapStep(recapIndex + 1, true);
    });
    recapBarEl.querySelector('[data-recap-play]')?.addEventListener('click', () => {
      if (recapPlaying) {
        stopRecapAutoplay();
        renderRecapBar();
      } else {
        recapPlaying = true;
        if (recapIndex >= recapFrames.length - 1) {
          goToRecapStep(0, true);
        } else {
          renderRecapBar();
          scheduleRecapNext();
        }
      }
    });
    recapBarEl.querySelector('[data-recap-exit]')?.addEventListener('click', () => {
      exitRecap();
    });
  }

  function goToRecapStep(index: number, forward: boolean): void {
    if (!recapActive || recapFrames.length === 0) return;
    recapIndex = Math.max(0, Math.min(recapFrames.length - 1, index));
    const frame = recapFrames[recapIndex];
    currentState = frame.state;
    boardRenderer.clearActionCallout();
    renderAll();
    renderRecapBar();
    boardRenderer.playTransitionEffects(frame.diff, { persistentHighlights: true });
    if (forward) {
      audio.play(frame.sound);
    }
    if (recapPlaying) {
      scheduleRecapNext();
    }
  }

  function startRecap(): void {
    if (!liveState || tutorialMode || replayActive || analysisMode) return;
    const range = findSinceLastTurnRange(liveState, currentSeat);
    if (!range) return;
    const frames = buildRecapFrames(liveState, range.startIndex, range.endIndex);
    if (frames.length === 0) return;

    writeSeenCursor(liveState, logLength(liveState));
    recapFrames = frames;
    recapActive = true;
    recapIndex = 0;
    recapPlaying = false;
    cancelBoardTargeting();
    dialogsComp.closeConfirmation();
    goToRecapStep(0, true);
  }

  function exitRecap(): void {
    if (!recapActive) return;
    stopRecapAutoplay();
    recapActive = false;
    recapFrames = [];
    recapIndex = 0;
    recapBarEl.hidden = true;
    recapBarEl.innerHTML = '';
    if (liveState) {
      writeSeenCursor(liveState, logLength(liveState));
      currentState = liveState;
    }
    renderAll();
  }

  const onRecapKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && recapActive) {
      exitRecap();
    }
  };
  document.addEventListener('keydown', onRecapKeyDown);

  function isInteractionLocked(): boolean {
    return replayActive || recapActive || tutorialReadOnly;
  }

  function hasInTurnUndo(): boolean {
    if (tutorialMode || replayActive || analysisMode || !currentState || currentSeat === undefined) {
      return false;
    }
    return currentState._canUndoPlayer === currentSeat;
  }

  function computePlatformUndoSecondsLeft(): number | null {
    if (!platformUndoAvailable || platformUndoExpiresAt === null) return null;
    const ms = platformUndoExpiresAt - Date.now();
    return ms > 0 ? Math.ceil(ms / 1000) : 0;
  }

  function stopUndoCountdown(): void {
    if (undoCountdownTimer !== undefined) {
      window.clearInterval(undoCountdownTimer);
      undoCountdownTimer = undefined;
    }
  }

  function syncUndoCountdown(): void {
    stopUndoCountdown();
    if (!platformUndoAvailable || platformUndoExpiresAt === null) return;
    if (platformUndoExpiresAt <= Date.now()) {
      platformUndoAvailable = false;
      platformUndoExpiresAt = null;
      return;
    }
    undoCountdownTimer = window.setInterval(() => {
      if (!platformUndoAvailable || platformUndoExpiresAt === null || platformUndoExpiresAt <= Date.now()) {
        platformUndoAvailable = false;
        platformUndoExpiresAt = null;
        stopUndoCountdown();
      }
      if (currentState) {
        headerComp.render(currentState, buildRenderContext());
      }
    }, 500);
  }

  function buildRenderContext(): ViewerRenderContext {
    const inTurn = hasInTurnUndo();
    const secs = computePlatformUndoSecondsLeft();
    const platformActive =
      !tutorialMode &&
      !replayActive &&
      !analysisMode &&
      platformUndoAvailable &&
      (platformUndoExpiresAt === null || (secs !== null && secs > 0));

    const recapInfo = getRecapAvailability();

    return {
      activeSeat: currentSeat,
      colorBlind,
      avatars,
      bgs: resolveEffectiveBgsAppearance(currentState, bgsAppearance, preferredPlayerColors, currentSeat),
      platformChat,
      chatUnreadCount,
      analysis: analysisMode,
      replayActive,
      replayIndex,
      replayEnd: liveState ? logLength(liveState) : 0,
      tutorialReadOnly,
      undoAvailable: inTurn || platformActive,
      undoSecondsLeft: inTurn ? null : secs,
      undoPending,
      recapAvailable: recapInfo.available,
      recapActive,
      recapUnreadCount: recapInfo.unreadCount
    };
  }

  function hideErrorToast(): void {
    if (toastTimer !== undefined) {
      window.clearTimeout(toastTimer);
      toastTimer = undefined;
    }
    toastEl.style.display = 'none';
    toastEl.innerHTML = '';
  }

  function showErrorToast(message: string): void {
    hideErrorToast();
    toastEl.innerHTML = `
      <span class="itsote-toast-icon" aria-hidden="true">⚠</span>
      <span class="itsote-toast-text">${escapeHtml(message)}</span>
      <button type="button" class="itsote-toast-close" aria-label="${escapeHtml(t('toast.dismiss'))}" title="${escapeHtml(t('toast.dismiss'))}">✕</button>
    `;
    toastEl.style.display = 'flex';
    toastEl.querySelector('.itsote-toast-close')?.addEventListener('click', hideErrorToast);
    toastTimer = window.setTimeout(hideErrorToast, TOAST_AUTO_DISMISS_MS);
  }

  function dispatchMove(move: Move): void {
    if (isInteractionLocked()) return;
    hideErrorToast();
    cancelBoardTargeting();
    sendMove(move);
  }

  const boardRenderer = new BoardRenderer(boardContainer);
  boardRenderer.setSoundCallback((cue) => audio.play(cue));
  const headerComp = new HeaderComponent(
    headerEl,
    () => {
      openChat();
    },
    () => {
      if (undoPending || isInteractionLocked()) return;
      if (hasInTurnUndo()) {
        undoPending = true;
        if (currentState) headerComp.render(currentState, buildRenderContext());
        dispatchMove({ type: 'undo' });
        return;
      }
      if (platformUndoAvailable) {
        undoPending = true;
        if (currentState) headerComp.render(currentState, buildRenderContext());
        audio.play('undo');
        onUndo();
      }
    },
    () => {
      if (recapActive) exitRecap();
      else startRecap();
    }
  );
  const playersComp = new PlayersComponent(playersEl, {
    onOpenPlayer: (seat) => {
      openPlayer(seat);
    },
    onHoverPlayer: (seat, el) => {
      const rect = el.getBoundingClientRect();
      hoverPlayer(seat, {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height
      });
    },
    onLeavePlayer: () => {
      leavePlayer();
    }
  });
  const logComp = new LogComponent(logEl);

  const dialogsComp = new DialogsComponent(overlayEl, bannerEl, (move) => {
    dispatchMove(move);
  });

  const actionsComp = new ActionsComponent(actionsEl, {
    onSendMove: (move) => {
      dispatchMove(move);
    },
    onRequestConfirmation: (title, message, onConfirm, options) => {
      if (isInteractionLocked()) return;
      dialogsComp.showConfirmation(title, message, onConfirm, options);
    },
    onRequestBoardTarget: (prompt, mode, callback) => {
      if (isInteractionLocked()) return;
      setupBoardTargeting(prompt, mode, callback);
    },
    onShowActionPrompt: (prompt) => {
      if (isInteractionLocked()) return;
      dialogsComp.showActionPrompt(prompt);
    },
    onCancelTargetMode: () => {
      cancelBoardTargeting(true);
    },
    onShowError: (message) => {
      showErrorToast(message);
    }
  });

  dialogsComp.setCancelCallback(() => {
    cancelBoardTargeting(true);
  });

  function cancelBoardTargeting(restoreActionPrompt = false): void {
    pendingBoardTargetCallback = null;
    boardRenderer.clearSelectableSpaces();
    if (restoreActionPrompt && !isInteractionLocked() && currentState) {
      const activePlayer = currentState.players[currentState.activePlayerIndex];
      const canSelectAction =
        currentState.phase === 'phase_4_actions' &&
        currentSeat !== undefined &&
        currentSeat === currentState.activePlayerIndex &&
        !activePlayer?.hasPassedActionPhase &&
        !currentState.pendingDecision;
      if (canSelectAction) {
        dialogsComp.showActionPrompt(t('prompt.selectCard'));
        return;
      }
    }
    dialogsComp.hideTargetBanner();
  }

  function setupBoardTargeting(
    prompt: string,
    mode: string,
    callback: BoardTargetCallback,
    filter?: (target: SpaceSelectionTarget) => boolean
  ): void {
    if (!currentState || isInteractionLocked()) return;
    pendingBoardTargetCallback = callback;
    const rawTargets = getValidTargetsForMode(currentState, mode, currentSeat);
    const targets = filter ? rawTargets.filter(filter) : rawTargets;
    const canCancel =
      !mode.startsWith('elector_candidates_') &&
      mode !== 'empty_city' &&
      mode !== 'emperor_successor_noble' &&
      mode !== 'dethroned_emperor' &&
      mode !== 'setup_elector' &&
      currentState.phase !== 'manual_setup' &&
      currentState.pendingDecision?.type !== 'place_son';
    if (targets.length === 0) {
      dialogsComp.showTargetBanner(t('prompt.noEligibleTargets', { prompt }), canCancel);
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
    if (isInteractionLocked()) return;
    const decision = data.pendingDecision;
    if (!decision) return;

    const isMyTurn = currentSeat === undefined || decision.activePlayers.includes(currentSeat);
    if (!isMyTurn) return;

    if (decision.type === 'emperor_succession_choice') {
      setupBoardTargeting(
        t('target.emperorSuccession'),
        'emperor_successor_noble',
        (targetData) => {
          dispatchMove({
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
      const nobleStatus = noble
        ? t('common.yearOldNoble', {
            age: noble.age,
            kind: noble.side === 'couple' ? t('common.marriedCouple') : t('common.baron')
          })
        : t('common.formerEmperor');
      setupBoardTargeting(
        t('target.dethronedEmperor', { nobleStatus }),
        'dethroned_emperor',
        (targetData) =>
          dispatchMove({
            type: 'place_dethroned_emperor',
            electorate: targetData.electorate as ElectorateId,
            spaceIndex: targetData.spaceIndex as number
          })
      );
      return;
    }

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

    if (decision.type === 'place_son') {
      setupBoardTargeting(t('target.placeSon'), 'empty_aristocrat', (targetData) => {
        dispatchMove({
          type: 'place_son',
          electorate: targetData.electorate as ElectorateId,
          spaceIndex: targetData.spaceIndex as number
        });
      });
    }

    if (decision.type === 'marriage_offer' && decision.data?.step !== 'respond') {
      setupBoardTargeting(t('target.proposeMarriage'), 'opponent_baron', (targetData) => {
        const eId = targetData.electorate as ElectorateId;
        const idx = targetData.spaceIndex as number;
        const piece = currentState?.electorates[eId]?.aristocratSpaces[idx] as Aristocrat;
        if (piece) {
          dispatchMove({
            type: 'propose_marriage',
            targetPlayer: piece.player,
            electorate: eId,
            spaceIndex: idx
          });
        }
      });
    }

    if (decision.type === 'elector_choice') {
      const eId = decision.data?.electorate as ElectorateId;
      setupBoardTargeting(
        t('target.electorChoice', { electorate: getElectorateShortName(eId) }),
        `elector_candidates_${eId}`,
        (targetData) => {
          dispatchMove({
            type: 'select_elector',
            electorate: eId,
            spaceIndex: targetData.spaceType === 'privilege' ? -1 : (targetData.spaceIndex as number)
          });
        }
      );
    }

    if (decision.type === 'place_vacated_elector') {
      const eId = decision.data?.electorate as ElectorateId;
      setupBoardTargeting(
        t('target.vacatedElector', { electorate: getElectorateShortName(eId) }),
        `empty_aristocrat_in_${eId}`,
        (targetData) => {
          dispatchMove({
            type: 'place_vacated_elector',
            electorate: eId,
            spaceIndex: targetData.spaceIndex as number
          });
        }
      );
    }

    if (decision.type === 'gray_eminence_choice') {
      setupBoardTargeting(t('target.grayEminence'), 'gray_eminence_electorate', (targetData) =>
        dispatchMove({ type: 'place_gray_eminence', electorate: targetData.electorate as ElectorateId })
      );
    }

    if (decision.type === 'emperor_noble_choice') {
      setupBoardTargeting(t('target.emperorNoble'), 'own_noble', (targetData) => {
        dispatchMove({
          type: 'select_new_emperor_noble',
          electorate: targetData.electorate as ElectorateId,
          spaceIndex: targetData.spaceIndex,
          grayEminence: targetData.spaceType === 'privilege'
        });
      });
    }

    if (decision.type === 'emperor_city_choice' && decision.data?.action === 'place_empire_city') {
      setupBoardTargeting(t('target.emperorPlaceCity'), 'empty_city', (targetData) => {
        dispatchMove({
          type: 'emperor_place_city',
          electorate: targetData.electorate as ElectorateId,
          spaceIndex: targetData.spaceIndex as number
        });
      });
    }

    if (decision.type === 'emperor_city_choice' && decision.data?.action === 'move_empire_city') {
      setupBoardTargeting(t('target.emperorMoveCity1'), 'empire_city', (fromData) => {
        setupBoardTargeting(t('target.emperorMoveCity2'), 'empty_city', (toData) => {
          dispatchMove({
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
        });
      });
    }
  }

  function renderAll(): void {
    if (!currentState) return;
    const ctx = buildRenderContext();

    boardRenderer.clearSelectableSpaces();
    pendingBoardTargetCallback = null;

    let manualSetupTargeted = false;
    if (
      !isInteractionLocked() &&
      currentState.phase === 'manual_setup' &&
      (currentSeat === undefined || currentSeat === currentState.activePlayerIndex)
    ) {
      manualSetupTargeted = true;
      const step = currentState.setupStep ?? 0;
      if (step === -1) {
        const playerName =
          currentState.players[currentState.activePlayerIndex]?.name ?? t('common.theEmperor');
        setupBoardTargeting(
          t('target.manualSetupEmpireCity', { name: playerName }),
          'empty_city',
          (targetData) => {
            dispatchMove({
              type: 'emperor_place_city',
              electorate: targetData.electorate as ElectorateId,
              spaceIndex: targetData.spaceIndex as number
            });
          }
        );
      } else {
        const isElector = step === 0;
        const isKnight = step === 4;
        const setupMode = isElector
          ? 'setup_elector'
          : isKnight
            ? 'empty_knight_target'
            : 'empty_aristocrat';
        const stepKey = `target.manualSetup.step${Math.max(0, Math.min(4, step))}` as MessageKey;
        const playerName =
          currentState.players[currentState.activePlayerIndex]?.name ??
          t('common.playerFallback', { num: currentState.activePlayerIndex + 1 });
        setupBoardTargeting(
          t('target.manualSetupRound', {
            round: step + 1,
            name: playerName,
            stepLabel: t(stepKey)
          }),
          setupMode,
          (targetData) => {
            dispatchMove({
              type: 'setup_place_noble',
              electorate: targetData.electorate as ElectorateId,
              spaceType: targetData.spaceType as 'elector' | 'aristocrat' | 'castle',
              spaceIndex: targetData.spaceIndex as number
            });
          }
        );
      }
    }

    const activePlayer = currentState.players[currentState.activePlayerIndex];
    const canSelectAction =
      !isInteractionLocked() &&
      currentState.phase === 'phase_4_actions' &&
      currentSeat !== undefined &&
      currentSeat === currentState.activePlayerIndex &&
      !activePlayer?.hasPassedActionPhase &&
      !currentState.pendingDecision;

    if (isInteractionLocked()) {
      dialogsComp.hideTargetBanner();
    } else if (canSelectAction) {
      dialogsComp.showActionPrompt(t('prompt.selectCard'));
    } else if (!manualSetupTargeted) {
      dialogsComp.hideTargetBanner();
    }

    const usablePrivileges: ElectorateId[] = [];
    if (canSelectAction && activePlayer) {
      const privCandidates: ElectorateId[] = ['trier', 'koln', 'rhein', 'brandenburg'];
      for (const eId of privCandidates) {
        const eState = currentState.electorates[eId];
        const hasResource = eId !== 'rhein' || activePlayer.baronsInSupply > 0;
        if (
          eState &&
          !eState.isClosed &&
          eState.elector?.player === activePlayer.id &&
          !eState.privilegeUsed &&
          hasResource
        ) {
          usablePrivileges.push(eId);
        }
      }
    }

    headerComp.render(currentState, ctx);
    playersComp.render(currentState, ctx);
    actionsComp.render(currentState, ctx);
    logComp.render(currentState, ctx);
    boardRenderer.render(currentState, {
      colorBlind: ctx.colorBlind,
      bgs: ctx.bgs
    });
    if (usablePrivileges.length > 0) {
      boardRenderer.setPrivilegeTriggers(usablePrivileges, (eId) => {
        if (!currentState || isInteractionLocked()) return;
        actionsComp.triggerPrivilege(currentState, eId);
      });
    } else {
      boardRenderer.clearPrivilegeTriggers();
    }
    if (canSelectAction && activePlayer) {
      const playerId = activePlayer.id;
      boardRenderer.setContextActionHandler(
        (region) => (currentState ? getContextActionsForRegion(currentState, region, playerId) : []),
        (action) => {
          if (!currentState || isInteractionLocked()) return;
          if (action.move) {
            dispatchMove(action.move);
            return;
          }
          if (action.followUp) {
            const { prompt, mode, excludeElectorate, excludeRegionId, buildMove } = action.followUp;
            const filter =
              excludeElectorate || excludeRegionId
                ? (target: SpaceSelectionTarget) =>
                    (!excludeElectorate || target.electorateId !== excludeElectorate) &&
                    (!excludeRegionId || target.id !== excludeRegionId)
                : undefined;
            setupBoardTargeting(prompt, mode, (selected) => dispatchMove(buildMove(selected)), filter);
          }
        }
      );
    } else {
      boardRenderer.setContextActionHandler(undefined, undefined);
    }
    dialogsComp.renderDecision(currentState, currentSeat);
    checkAutomaticPendingDecisions(currentState);
  }

  return {
    appEl,
    tutorialSlot,

    onState(state: GameData) {
      const nextJson = JSON.stringify(state);
      const hadUndoPending = undoPending;
      undoPending = false;
      if (!replayActive && liveStateJson === nextJson) {
        if (hadUndoPending && currentState) {
          headerComp.render(currentState, buildRenderContext());
        }
        return;
      }

      const previousState = liveState;
      liveState = structuredClone(state);
      liveStateJson = nextJson;

      if (recapActive) {
        exitRecap();
      }

      if (replayActive) {
        const end = logLength(liveState);
        replayIndex = Math.max(0, Math.min(end, replayIndex));
        setReplayInfo({ start: 0, current: replayIndex, end });
        renderAll();
        return;
      }

      ++agingAnimationId;
      currentState = liveState;
      cancelBoardTargeting();
      renderAll();

      const liveLen = logLength(liveState);
      if (!previousState) {
        // Initial load: initialize seen cursor if never saved; otherwise preserve earlier cursor
        // so the "Since last turn" button displays an unread badge for moves that arrived while away.
        const prevSeen = readSeenCursor(liveState);
        if (prevSeen === null || prevSeen > liveLen) {
          writeSeenCursor(liveState, liveLen);
          headerComp.render(liveState, buildRenderContext());
        }
        return;
      }

      // Live state transition while viewing: update seen cursor, play animation + sound + callout!
      writeSeenCursor(liveState, liveLen);
      if (animateAging && !tutorialMode) {
        const summary = describeLiveTransition(previousState, liveState);
        if (summary) {
          boardRenderer.playTransitionEffects(summary.diff);
          audio.play(summary.sound);
          const effectiveBgs = resolveEffectiveBgsAppearance(
            liveState,
            bgsAppearance,
            preferredPlayerColors,
            currentSeat
          );
          const playerColor =
            summary.player !== undefined
              ? getPlayerHex(liveState, summary.player, effectiveBgs)
              : undefined;
          boardRenderer.showActionCallout({
            icon: summary.icon,
            playerColor,
            title: summary.title,
            lines: summary.lines
          });
        }
      }
    },

    onPlayer({ index }) {
      if (index === currentSeat) return;
      currentSeat = index;
      renderAll();
    },

    onAvatars(urls) {
      const nextAvatars = Array.isArray(urls) ? [...urls] : [];
      if (JSON.stringify(nextAvatars) === JSON.stringify(avatars)) return;
      avatars = nextAvatars;
      if (currentState) {
        playersComp.render(currentState, buildRenderContext());
      }
    },

    onTheme({ dark }) {
      appEl.dataset.theme = dark ? 'dark' : 'light';
    },

    onChatUnread(count) {
      const next = Number.isSafeInteger(count) && count > 0 ? count : 0;
      if (next === chatUnreadCount) return;
      chatUnreadCount = next;
      // Chat updates must not reset board targeting or open game dialogs.
      if (currentState) {
        const chatFocused = document.activeElement === appEl.querySelector('#btn-open-chat');
        headerComp.render(currentState, buildRenderContext());
        if (chatFocused) appEl.querySelector<HTMLButtonElement>('#btn-open-chat')?.focus({ preventScroll: true });
      }
    },

    onPreferences(preferences) {
      const prefs = preferences as Record<string, unknown>;
      let changed = false;

      if (typeof prefs.locale === 'string') {
        const beforeLang = appEl.lang;
        setLocale(prefs.locale, () => {
          applyLocaleAttributes(appEl);
          renderAll();
        });
        applyLocaleAttributes(appEl);
        if (appEl.lang !== beforeLang) changed = true;
      }

      if ('colorBlind' in prefs) {
        const nextColorBlind = prefs.colorBlind === true;
        if (nextColorBlind !== colorBlind) {
          colorBlind = nextColorBlind;
          appEl.dataset.colorBlind = colorBlind ? 'true' : 'false';
          changed = true;
        }
      }

      if ('bgs' in prefs) {
        if (JSON.stringify(preferences.bgs) !== JSON.stringify(bgsAppearance)) {
          bgsAppearance = preferences.bgs;
          changed = true;
        }
      }

      if ('preferredPlayerColors' in prefs) {
        const nextPreferred = Array.isArray(prefs.preferredPlayerColors)
          ? (prefs.preferredPlayerColors as (string | null)[])
          : undefined;
        if (JSON.stringify(nextPreferred) !== JSON.stringify(preferredPlayerColors)) {
          preferredPlayerColors = nextPreferred;
          changed = true;
        }
      }

      if ('platformChat' in prefs) {
        const nextChat = prefs.platformChat === true;
        if (nextChat !== platformChat) {
          platformChat = nextChat;
          changed = true;
        }
      }

      if ('analysis' in prefs) {
        const nextAnalysis = prefs.analysis === true;
        if (nextAnalysis !== analysisMode) {
          analysisMode = nextAnalysis;
          audio.setEnabled(!analysisMode && soundEnabled);
          changed = true;
        }
      }

      if ('sound' in prefs) {
        soundEnabled = prefs.sound !== false;
        audio.setEnabled(!analysisMode && soundEnabled);
      }

      if (changed) {
        renderAll();
      }
    },

    onReplayStart() {
      ++agingAnimationId;
      if (recapActive) exitRecap();
      boardRenderer.clearActionCallout();
      replayActive = true;
      cancelBoardTargeting();
      dialogsComp.closeConfirmation();
      hideErrorToast();
      const end = liveState ? logLength(liveState) : 0;
      replayIndex = end;
      currentState = liveState;
      setReplayInfo({ start: 0, current: replayIndex, end });
      renderAll();
    },

    onReplayTo(index) {
      if (!liveState) return;
      ++agingAnimationId;
      const prevReplayIndex = replayIndex;
      const prevReplayState = replayActive ? currentState : undefined;
      replayActive = true;
      cancelBoardTargeting();
      dialogsComp.closeConfirmation();
      const end = logLength(liveState);
      replayIndex = Math.max(0, Math.min(end, Math.floor(index)));
      try {
        currentState = replay(liveState, { to: replayIndex });
      } catch {
        currentState = liveState;
      }
      setReplayInfo({ start: 0, current: replayIndex, end });
      renderAll();

      // Play animations, callout, and sound when stepping forward 1 move in BGS replay;
      // show silent callout + highlights when jumping/stepping to any move > 0.
      if (replayIndex === 0) {
        boardRenderer.clearActionCallout();
        return;
      }
      const isForwardSingleStep = replayIndex === prevReplayIndex + 1 && Boolean(prevReplayState);
      let beforeStep: GameData | undefined = isForwardSingleStep ? prevReplayState : undefined;
      if (!beforeStep) {
        try {
          beforeStep = replay(liveState, { to: replayIndex - 1 });
        } catch {
          beforeStep = undefined;
        }
      }
      if (beforeStep && currentState) {
        const summary = describeLiveTransition(beforeStep, currentState);
        if (summary) {
          if (isForwardSingleStep) {
            boardRenderer.playTransitionEffects(summary.diff);
            audio.play(summary.sound);
          } else {
            boardRenderer.playTransitionEffects(
              { ...summary.diff, addedRegions: [], movedPieces: [], agedPieces: [], marriedRegions: [] },
              { persistentHighlights: true }
            );
          }
          const effectiveBgs = resolveEffectiveBgsAppearance(
            currentState,
            bgsAppearance,
            preferredPlayerColors,
            currentSeat
          );
          const playerColor =
            summary.player !== undefined
              ? getPlayerHex(currentState, summary.player, effectiveBgs)
              : undefined;
          boardRenderer.showActionCallout({
            icon: summary.icon,
            playerColor,
            title: summary.title,
            lines: summary.lines
          });
        }
      }
    },

    onReplayEnd() {
      ++agingAnimationId;
      replayActive = false;
      cancelBoardTargeting();
      dialogsComp.closeConfirmation();
      currentState = liveState;
      renderAll();
    },

    onMoveResult({ ok, error }) {
      undoPending = false;
      if (ok) {
        hideErrorToast();
      } else {
        audio.play('error');
        if (currentState) headerComp.render(currentState, buildRenderContext());
        const msg = error?.trim()
          ? t('toast.moveFailed', { error: error.trim() })
          : t('toast.moveFailed', { error: 'Invalid move' });
        showErrorToast(msg);
      }
    },

    onUndoAvailable(available: boolean) {
      platformUndoAvailable = available === true;
      if (!platformUndoAvailable) {
        platformUndoExpiresAt = null;
      }
      undoPending = false;
      syncUndoCountdown();
      if (currentState) headerComp.render(currentState, buildRenderContext());
    },

    onUndoState(state: { available: boolean; expiresAt?: number | null }) {
      platformUndoAvailable = state.available === true;
      platformUndoExpiresAt =
        platformUndoAvailable && typeof state.expiresAt === 'number' && Number.isFinite(state.expiresAt)
          ? state.expiresAt
          : null;
      undoPending = false;
      syncUndoCountdown();
      if (currentState) headerComp.render(currentState, buildRenderContext());
    },

    setTutorialReadOnly(readOnly: boolean) {
      tutorialReadOnly = readOnly;
      if (readOnly) {
        cancelBoardTargeting();
        dialogsComp.closeConfirmation();
      }
      renderAll();
    },

    refreshLocale() {
      applyLocaleAttributes(appEl);
      renderAll();
    },

    render() {
      renderAll();
    },

    destroy() {
      ++agingAnimationId;
      stopUndoCountdown();
      stopRecapAutoplay();
      document.removeEventListener('keydown', onRecapKeyDown);
      audio.destroy();
      hideErrorToast();
      dialogsComp.closeConfirmation();
      boardRenderer.destroy();
      appEl.remove();
    }
  };
}
