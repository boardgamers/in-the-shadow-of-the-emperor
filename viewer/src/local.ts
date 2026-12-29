import { currentPlayer, ended, init, move } from '../../engine/src/index.js';
import { choosePhase3Move, choosePhase4Move, choosePhase5Move, choosePhase6Move, choosePhase7Move } from './bot.js';
import type { ElectorateState, GameData, Move } from './types.js';

interface SetupCandidate {
  electorate: ElectorateState;
  spaceType: 'elector' | 'aristocrat' | 'castle';
  spaceIndex: number;
}
import { SUPPORTED_LOCALES } from './i18n.js';
import { isTutorialChapterId, TUTORIAL_CHAPTERS } from './tutorials/metadata.js';
import { viewer } from './viewer.js';

const appRoot = document.querySelector<HTMLElement>('#app');
if (!appRoot) throw new Error('#app element not found');

const urlParams = new URLSearchParams(window.location.search);
const requestedTutorial = urlParams.get('tutorial');
if (requestedTutorial && isTutorialChapterId(requestedTutorial)) {
  const locale = urlParams.get('locale') ?? 'en';
  const chapterIndex = TUTORIAL_CHAPTERS.findIndex((c) => c.id === requestedTutorial);
  const nextMeta = TUTORIAL_CHAPTERS[chapterIndex + 1];
  const tutorialMount = document.createElement('div');
  tutorialMount.id = 'tutorial-mount';
  appRoot.append(tutorialMount);
  void viewer.launchTutorial('#tutorial-mount', {
    chapter: requestedTutorial,
    locale,
    nextChapter: nextMeta
      ? {
          title: nextMeta.title,
          open: () => {
            const nextUrl = new URL(window.location.href);
            nextUrl.searchParams.set('tutorial', nextMeta.id);
            window.location.assign(nextUrl.toString());
          }
        }
      : undefined
  });
} else {
  initLocalApp(appRoot);
}

function initLocalApp(appRoot: HTMLElement): void {
// Local dev top testing toolbar
const toolbar = document.createElement('div');
toolbar.className = 'itsote-local-toolbar';
toolbar.style.cssText = `
  display: flex;
  align-items: center;
  padding: 0.6rem 20px;
  background: #0f172a;
  border-bottom: 2px solid #334155;
  color: #f8fafc;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 0.88rem;
  z-index: 100;
  position: relative;
`;

const localeOptionsHtml = SUPPORTED_LOCALES
  .map((code) => `<option value="${code}">${code}</option>`)
  .join('');

toolbar.innerHTML = `
  <div style="display:flex;align-items:center;flex-wrap:wrap;gap:0.85rem;width:100%;max-width:1600px;margin:0 auto;">
    <div style="display:flex;align-items:center;gap:0.4rem">
      <label for="seat-select"><strong>Seat:</strong></label>
      <select id="seat-select" style="background:#1e293b;color:#f8fafc;border:1px solid #475569;padding:4px 8px;border-radius:6px;">
        <option value="hotseat">🔄 Hotseat (Follow Current Turn)</option>
        <option value="spectator">👁️ Spectator</option>
      </select>
    </div>

    <div style="display:flex;align-items:center;gap:0.4rem">
      <label for="theme-select"><strong>Theme:</strong></label>
      <select id="theme-select" style="background:#1e293b;color:#f8fafc;border:1px solid #475569;padding:4px 8px;border-radius:6px;">
        <option value="dark" selected>🌙 Dark</option>
        <option value="light">☀️ Light</option>
      </select>
    </div>

    <label style="display:inline-flex;align-items:center;gap:0.4rem;cursor:pointer;">
      <input id="colorblind-toggle" type="checkbox" />
      <strong>Color-blind</strong>
    </label>

    <div style="display:flex;align-items:center;gap:0.4rem">
      <label for="locale-select"><strong>Locale:</strong></label>
      <select id="locale-select" style="background:#1e293b;color:#f8fafc;border:1px solid #475569;padding:4px 8px;border-radius:6px;">
        ${localeOptionsHtml}
      </select>
    </div>

    <button id="btn-restart" style="background:#2563eb;color:#fff;border:none;padding:5px 14px;border-radius:6px;font-weight:600;cursor:pointer;">
      ⚙️ New Game Setup
    </button>
    <button id="btn-next-action" style="display:none;margin-left:auto;background:#16a34a;color:#fff;border:none;padding:5px 14px;border-radius:6px;font-weight:600;cursor:pointer;">
      Next action
    </button>
  </div>
`;

const setupScreen = document.createElement('section');
setupScreen.className = 'launch-setup-screen';
setupScreen.innerHTML = `
  <div class="launch-setup-card">
    <div class="launch-setup-emblem">♛</div>
    <h1>In the Shadow of the Emperor</h1>
    <p class="launch-setup-intro">Choose your players and how the starting pieces are arranged.</p>
    <label class="launch-setup-field" for="launch-player-count">
      <span>Number of players</span>
      <select id="launch-player-count">
        <option value="2">2 Players</option>
        <option value="3">3 Players</option>
        <option value="4" selected>4 Players</option>
      </select>
    </label>
    <label class="launch-setup-field" for="launch-bot-count">
      <span>Number of bots</span>
      <select id="launch-bot-count">
        <option value="0" selected>0 bots</option>
      </select>
    </label>
    <label class="launch-setup-field" id="launch-auto-play-field" for="launch-auto-play">
      <span>Bot actions</span>
      <span><input id="launch-auto-play" type="checkbox" checked> Auto-play bots</span>
    </label>
    <label class="launch-setup-field" for="launch-setup-mode">
      <span>Piece setup</span>
      <select id="launch-setup-mode">
        <option value="shuffle" selected>Shuffle (automatic)</option>
        <option value="manual">Manual</option>
      </select>
    </label>
    <p class="launch-setup-note" id="launch-setup-note">Starting pieces will be arranged automatically.</p>
    <!-- Hidden until variable player powers are implemented; remove the hidden attribute to show it. -->
    <label class="launch-setup-field" for="launch-player-powers" hidden>
      <span><input id="launch-player-powers" type="checkbox" role="switch"> Enable Variable Player Powers</span>
    </label>
    <button class="launch-setup-start" id="launch-start" type="button">Start Game</button>
    <hr style="margin: 22px 0 14px; border: 0; border-top: 1px solid #334155;" />
    <label class="launch-setup-field" for="launch-tutorial-select">
      <span>Interactive Tutorials</span>
      <select id="launch-tutorial-select">
        ${TUTORIAL_CHAPTERS.map((c, idx) => `<option value="${c.id}">${idx + 1}. ${c.title}</option>`).join('')}
      </select>
    </label>
    <button class="launch-setup-start" id="launch-tutorial-btn" type="button" style="background:#334155;color:#f8fafc;">
      Launch Tutorial
    </button>
  </div>
`;

const gameMount = document.createElement('div');
gameMount.id = 'game-mount';
toolbar.hidden = true;
gameMount.hidden = true;
appRoot.append(setupScreen, toolbar, gameMount);

const seatSelect = toolbar.querySelector<HTMLSelectElement>('#seat-select')!;
const themeSelect = toolbar.querySelector<HTMLSelectElement>('#theme-select')!;
const colorBlindToggle = toolbar.querySelector<HTMLInputElement>('#colorblind-toggle')!;
const localeSelect = toolbar.querySelector<HTMLSelectElement>('#locale-select')!;
const restartBtn = toolbar.querySelector<HTMLButtonElement>('#btn-restart')!;
const nextActionBtn = toolbar.querySelector<HTMLButtonElement>('#btn-next-action')!;
const launchPlayerCount = setupScreen.querySelector<HTMLSelectElement>('#launch-player-count')!;
const launchBotCount = setupScreen.querySelector<HTMLSelectElement>('#launch-bot-count')!;
const autoPlayField = setupScreen.querySelector<HTMLElement>('#launch-auto-play-field')!;
const autoPlayToggle = setupScreen.querySelector<HTMLInputElement>('#launch-auto-play')!;
const setupMode = setupScreen.querySelector<HTMLSelectElement>('#launch-setup-mode')!;
const playerPowersToggle = setupScreen.querySelector<HTMLInputElement>('#launch-player-powers')!;
const setupNote = setupScreen.querySelector<HTMLElement>('#launch-setup-note')!;
const launchButton = setupScreen.querySelector<HTMLButtonElement>('#launch-start')!;
const botSeats = new Set<number>();

function refreshBotCountOptions(): void {
  const maxBots = parseInt(launchPlayerCount.value, 10);
  const selectedBotCount = Math.min(parseInt(launchBotCount.value || '0', 10), maxBots);
  launchBotCount.replaceChildren(
    ...Array.from({ length: maxBots + 1 }, (_, botCount) =>
      new Option(`${botCount} ${botCount === 1 ? 'bot' : 'bots'}`, String(botCount))
    )
  );
  launchBotCount.value = String(selectedBotCount);
  // Auto-play only matters in a fully automated game (every seat is a bot), e.g. to watch the bots play.
  const allBots = selectedBotCount === maxBots;
  autoPlayToggle.disabled = !allBots;
  autoPlayField.classList.toggle('is-disabled', !allBots);
  autoPlayField.title = allBots ? '' : 'Available when every player is a bot';
}

function refreshSeatOptions(): void {
  const selectedSeat = seatSelect.value;
  seatSelect.replaceChildren(
    new Option('🔄 Hotseat (Follow Current Turn)', 'hotseat'),
    ...state.players.map(player => new Option(
      `${player.name} · ${botSeats.has(player.id) ? 'Bot' : `Seat ${player.id + 1}`} (${player.color[0].toUpperCase()}${player.color.slice(1)})`,
      String(player.id)
    )),
    new Option('👁️ Spectator', 'spectator')
  );
  seatSelect.value = [...seatSelect.options].some(option => option.value === selectedSeat)
    ? selectedSeat
    : 'hotseat';
}

const events = viewer.launch('#game-mount');
// Stands in for the EngineContext BGS passes to the engine: the host, not the
// engine, supplies the time that log entries are stamped with.
function hostContext(): { now: number } {
  return { now: Date.now() };
}

let state: GameData = init(4, [], {}, 'local-seed', undefined, hostContext());
let botTurnTimer: ReturnType<typeof setTimeout> | undefined;

function getSeat(): number | undefined {
  const val = seatSelect.value;
  if (val === 'spectator') return undefined;
  if (val === 'hotseat') {
    const cur = currentPlayer(state);
    const seat = Array.isArray(cur) ? cur[0] : cur;
    return seat !== undefined && botSeats.has(seat) ? undefined : seat;
  }
  return parseInt(val, 10);
}

function sync(): void {
  const seat = getSeat();
  const active = currentPlayer(state);
  const hotseatBotTurn = seatSelect.value === 'hotseat'
    && (typeof active === 'number' ? botSeats.has(active) : (Array.isArray(active) && active.some(p => botSeats.has(p))));
  const viewerSeat = hotseatBotTurn
    ? state.players.find(player => !botSeats.has(player.id))?.id
    : seat;
  events.emit('player', { index: viewerSeat });
  events.emit('state', structuredClone(state));
  nextActionBtn.style.display = manualBotActions ? '' : 'none';
  nextActionBtn.disabled = !hasBotTurn();
  scheduleBotTurn();
}

let manualBotActions = false;

function hasBotTurn(): boolean {
  if (!['manual_setup', 'phase_2_aging', 'phase_3_descendants', 'phase_4_actions', 'phase_5_new_electors', 'phase_6_elect_emperor', 'phase_7_emperor_action'].includes(state.phase)) return false;
  const active = currentPlayer(state);
  const activePlayer = typeof active === 'number' ? active : (Array.isArray(active) ? active.find(p => botSeats.has(p)) : undefined);
  return typeof activePlayer === 'number' && botSeats.has(activePlayer);
}

function scheduleBotTurn(): void {
  if (manualBotActions) return;
  if (botTurnTimer !== undefined || !['manual_setup', 'phase_2_aging', 'phase_3_descendants', 'phase_4_actions', 'phase_5_new_electors', 'phase_6_elect_emperor', 'phase_7_emperor_action'].includes(state.phase)) return;
  const active = currentPlayer(state);
  const activePlayer = typeof active === 'number' ? active : (Array.isArray(active) ? active.find(p => botSeats.has(p)) : undefined);
  if (typeof activePlayer !== 'number' || !botSeats.has(activePlayer)) return;

  botTurnTimer = setTimeout(() => {
    botTurnTimer = undefined;
    const active = currentPlayer(state);
    const activePlayer = typeof active === 'number' ? active : (Array.isArray(active) ? active.find(p => botSeats.has(p)) : undefined);
    if (!['manual_setup', 'phase_2_aging', 'phase_3_descendants', 'phase_4_actions', 'phase_5_new_electors', 'phase_6_elect_emperor', 'phase_7_emperor_action'].includes(state.phase)
      || typeof activePlayer !== 'number'
      || !botSeats.has(activePlayer)) return;

    runBotAction(activePlayer);
  }, 400);
}

function runBotAction(activePlayer: number): void {
    try {
      let botMove: Move;
      if (state.phase === 'manual_setup') {
        const stage = state.setupStep ?? 0;
        const candidates = Object.values(state.electorates).filter(e => !e.isClosed).flatMap((e): SetupCandidate[] => {
          if (stage === 0) return e.elector ? [] : [{ electorate: e, spaceType: 'elector', spaceIndex: 0 }];
          const aristocratSlot = e.aristocratSpaces.findIndex(space => space === null);
          if (stage !== 4) return aristocratSlot < 0 ? [] : [{ electorate: e, spaceType: 'aristocrat', spaceIndex: aristocratSlot }];
          if (aristocratSlot >= 0) return [{ electorate: e, spaceType: 'aristocrat', spaceIndex: aristocratSlot }];
          const castleSlot = e.castleSpaces.findIndex(space => space === null);
          return castleSlot < 0 ? [] : [{ electorate: e, spaceType: 'castle', spaceIndex: castleSlot }];
        });
        if (!candidates.length) throw new Error('No legal setup spaces remain for the bot.');

        // Spread each bot's own pieces across electorates first. The log then
        // helps balance overall setup density, with the latest logged choice
        // only breaking ties.
        const lastLoggedElectorate = [...state.log].reverse().find(entry =>
          entry.phase === 'manual_setup' && entry.electorateId
        )?.electorateId;
        const usedCount = new Map<string, number>();
        for (const entry of state.log) {
          if (entry.phase === 'manual_setup' && entry.electorateId) {
            usedCount.set(entry.electorateId, (usedCount.get(entry.electorateId) ?? 0) + 1);
          }
        }
        const withoutOwnPiece = candidates.filter(({ electorate }) => {
          if (electorate.elector?.player === activePlayer) return false;
          if (electorate.aristocratSpaces.some(piece => piece !== null && piece.player === activePlayer)) return false;
          return !electorate.castleSpaces.some(piece => piece?.player === activePlayer);
        });
        const spreadCandidates = withoutOwnPiece.length ? withoutOwnPiece : candidates;
        const leastUsedCount = Math.min(...spreadCandidates.map(candidate => usedCount.get(candidate.electorate.id) ?? 0));
        const leastUsedCandidates = spreadCandidates.filter(candidate =>
          (usedCount.get(candidate.electorate.id) ?? 0) === leastUsedCount
        );
        const candidate = leastUsedCandidates.find(item => item.electorate.id === lastLoggedElectorate)
          ?? leastUsedCandidates[0];
        botMove = { type: 'setup_place_noble', electorate: candidate.electorate.id, spaceType: candidate.spaceType, spaceIndex: candidate.spaceIndex };
      } else if (state.pendingDecision?.type === 'emperor_succession_choice') {
        botMove = choosePhase4Move(state, activePlayer);
      } else if (state.pendingDecision?.type === 'dethroned_emperor_choice') {
        botMove = choosePhase6Move(state, activePlayer);
      } else if (state.phase === 'phase_3_descendants') {
        botMove = choosePhase3Move(state, activePlayer);
      } else if (state.phase === 'phase_2_aging' || state.phase === 'phase_4_actions') {
        botMove = choosePhase4Move(state, activePlayer);
      } else if (state.phase === 'phase_5_new_electors') {
        botMove = choosePhase5Move(state, activePlayer);
      } else if (state.phase === 'phase_6_elect_emperor') {
        botMove = choosePhase6Move(state, activePlayer);
      } else {
        botMove = choosePhase7Move(state, activePlayer);
      }
      state = move(state, botMove, activePlayer, hostContext());
    } catch (error) {
      console.warn(`Bot ${state.players[activePlayer].name} could not complete its selected move.`, error);
      if (state.phase === 'phase_4_actions') {
        try {
          state = move(state, { type: 'pass_action_phase' }, activePlayer, hostContext());
        } catch (passError) {
          console.error(`Bot ${state.players[activePlayer].name} could not pass its action phase.`, passError);
          return;
        }
      } else {
        return;
      }
    }
    sync();
}

nextActionBtn.addEventListener('click', () => {
  if (!manualBotActions || !hasBotTurn()) return;
  const active = currentPlayer(state);
  const activePlayer = typeof active === 'number' ? active : (Array.isArray(active) ? active.find(p => botSeats.has(p)) : undefined);
  if (typeof activePlayer === 'number') runBotAction(activePlayer);
});

events.on('fetchState', sync);

function syncLocalPreferences(): void {
  const dark = themeSelect.value !== 'light';
  events.emit('theme', { dark });
  events.emit('preferences', {
    locale: localeSelect.value,
    colorBlind: colorBlindToggle.checked
  });
}

events.on('move', (moveInput: Move) => {
  let playerToMove = getSeat();
  if (playerToMove === undefined) {
    const cur = currentPlayer(state);
    playerToMove = Array.isArray(cur) ? cur[0] : cur;
  }
  if (playerToMove !== undefined && !botSeats.has(playerToMove)) {
    try {
      state = move(state, moveInput, playerToMove, hostContext());
      events.emit('move:result', { move: moveInput, ok: true });
      sync();
    } catch (err: unknown) {
      events.emit('move:result', {
        move: moveInput,
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }
});

seatSelect.addEventListener('change', sync);
themeSelect.addEventListener('change', syncLocalPreferences);
colorBlindToggle.addEventListener('change', syncLocalPreferences);
localeSelect.addEventListener('change', syncLocalPreferences);
launchPlayerCount.addEventListener('change', refreshBotCountOptions);
launchBotCount.addEventListener('change', refreshBotCountOptions);

restartBtn.addEventListener('click', () => {
  if (botTurnTimer !== undefined) clearTimeout(botTurnTimer);
  botTurnTimer = undefined;
  toolbar.hidden = true;
  gameMount.hidden = true;
  setupScreen.hidden = false;
});

setupMode.addEventListener('change', () => {
  const manual = setupMode.value === 'manual';
  setupNote.textContent = manual
    ? 'Players take turns placing starting pieces on the board in five rounds.'
    : 'Starting pieces will be arranged automatically.';
  launchButton.disabled = false;
});

launchButton.addEventListener('click', () => {
  const numPlayers = parseInt(launchPlayerCount.value, 10);
  const botCount = parseInt(launchBotCount.value, 10);
  botSeats.clear();
  for (let index = numPlayers - botCount; index < numPlayers; index++) botSeats.add(index);
  manualBotActions = botCount === numPlayers && !autoPlayToggle.checked;
  state = init(numPlayers, [], { setupMode: setupMode.value, variablePlayerPowers: playerPowersToggle.checked }, `seed-${Date.now()}`, undefined, hostContext());
  if (botCount === numPlayers) seatSelect.value = 'spectator';
  refreshSeatOptions();
  setupScreen.hidden = true;
  toolbar.hidden = false;
  nextActionBtn.style.display = manualBotActions ? '' : 'none';
  gameMount.hidden = false;
  syncLocalPreferences();
  sync();
});

const tutorialSelect = setupScreen.querySelector<HTMLSelectElement>('#launch-tutorial-select');
const tutorialBtn = setupScreen.querySelector<HTMLButtonElement>('#launch-tutorial-btn');
tutorialBtn?.addEventListener('click', () => {
  const chapter = tutorialSelect?.value;
  if (!chapter) return;
  const nextUrl = new URL(window.location.href);
  nextUrl.searchParams.set('tutorial', chapter);
  window.location.assign(nextUrl.toString());
});

// Prepare a hidden game state for the viewer bridge; the player sees setup first.
refreshBotCountOptions();
refreshSeatOptions();
}
