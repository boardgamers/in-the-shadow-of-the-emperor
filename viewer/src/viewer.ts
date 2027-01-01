import './asset-url.js';
import { registerViewer } from '@boardgamers/protocol/viewer';
import { ChatController } from '@boardgamers/protocol/chat';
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

    // Receive the host's total unread count (including team chat). Keep this
    // controller closed: only the visible platform dialog may mark messages read.
    const chat = new ChatController();
    chat.setOpen(false);
    const unsubscribeChat = chat.subscribe(({ unread }) => ui.onChatUnread(unread));

    return {
      chat,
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
      destroy() {
        unsubscribeChat();
        ui.destroy();
      }
    };
  },
  {
    tutorial: mountTutorial
  }
);
