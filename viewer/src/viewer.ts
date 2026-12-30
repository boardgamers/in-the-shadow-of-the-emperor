import './asset-url.js';
import { registerViewer } from '@boardgamers/protocol/viewer';
import { getValidTargetsForMode } from '../../engine/src/targets.js';
import { mountGameUI } from './game-ui.js';
import { mountTutorial } from './tutorials/mount.js';
import type { GameData, Move } from './types.js';
import './styles.css';

export { getValidTargetsForMode };
export { TUTORIAL_CHAPTERS, TUTORIAL_SECTIONS } from './tutorials/metadata.js';

export const viewer = registerViewer<GameData, Move>(
  'inTheShadowOfTheEmperor',
  ({ target, move: sendMove, setReplayInfo, openChat, openPlayer, hoverPlayer, leavePlayer, undo }) => {
    const ui = mountGameUI({
      target,
      onMove: sendMove,
      setReplayInfo,
      openChat,
      onUndo: () => {
        undo();
      },
      openPlayer,
      hoverPlayer,
      leavePlayer,
      animateAging: true,
      tutorialMode: false
    });

    return {
      onState: ui.onState,
      onPlayer: ui.onPlayer,
      onAvatars: ui.onAvatars,
      onTheme: ui.onTheme,
      onPreferences: ui.onPreferences,
      onReplayStart: ui.onReplayStart,
      onReplayTo: ui.onReplayTo,
      onReplayEnd: ui.onReplayEnd,
      onMoveResult: ui.onMoveResult,
      onUndoAvailable: ui.onUndoAvailable,
      onUndoState: ui.onUndoState,
      destroy: ui.destroy
    };
  },
  {
    tutorial: mountTutorial
  }
);
