import { PLAYER_HEX } from '../constants.js';
import type { GameData } from '../types.js';

const CARD_NAMES = [
  'Church Influence',
  "Foreign King's Daughter",
  'Gray Eminence',
  'Excommunication',
  'Indulgence',
  'Ordinance',
  'Promotion',
  'Permit',
  'Doctor',
  'Rival',
  'Pope',
  'Move'
];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Card names are styled only where the engine refers to a card: "used Doctor",
// "took the Rival card", "+1 from the Pope card", "from Church Influence".
// Plain uses of the same words ("Rival Ruby 3 votes", "moved a knight") stay as text.
const CARD_PATTERN = new RegExp(
  `\\b(used (?:the )?|took the |the |from )(${CARD_NAMES.map(name => escapeRegex(escapeHtml(name))).join('|')})\\b`,
  'g'
);

export function formatLogMessage(message: string): string {
  return escapeHtml(message).replace(
    CARD_PATTERN,
    (_match, prefix: string, cardName: string) => `${prefix}<b class="log-action-card"><i>${cardName}</i></b>`
  );
}

export class LogComponent {
  private container: HTMLElement;
  private isCollapsed = false;

  constructor(container: HTMLElement) {
    this.container = container;
  }

  public render(data: GameData): void {
    const logs = data.log || [];
    const reversedLogs = [...logs].reverse();

    this.container.innerHTML = `
      <div class="log-panel ${this.isCollapsed ? 'collapsed' : ''}">
        <div class="log-header">
          <div class="log-title">
            <span class="log-icon">📜</span>
            <span>Imperial Chronicle (${logs.length} entries)</span>
          </div>
          <button id="btn-toggle-log" class="btn-icon">
            ${this.isCollapsed ? '▲ Expand' : '▼ Collapse'}
          </button>
        </div>

        <div class="log-content" style="${this.isCollapsed ? 'display: none;' : ''}">
          ${
            reversedLogs.length === 0
              ? '<div class="log-empty">The chronicle is yet unwritten...</div>'
              : reversedLogs
                  .map((item) => {
                    const p = item.player !== undefined ? data.players[item.player] : null;
                    const message = item.message;
                    const colorDot = p
                      ? `<span class="log-player-dot" style="background: ${PLAYER_HEX[p.color]};" title="Player ${p.id + 1} (${p.color})"></span>`
                      : '';
                    // Entries logged without a BGS clock (timestamp 0) show no time.
                    const time = item.timestamp
                      ? new Date(item.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit'
                      })
                      : '';
                    const phaseNumber = item.phase.match(/^phase_(\d+)/)?.[1]
                      ?? (item.phase === 'game_ended' ? '8' : '0');

                    return `
                    <div class="log-entry${item.kind === 'header' ? ' log-entry-header' : ''}">
                      <span class="log-time">${time}</span>
                      <span class="log-round-badge">R${item.round}P${phaseNumber}</span>
                      ${colorDot}
                      <span class="log-msg">${formatLogMessage(message)}</span>
                    </div>
                  `;
                  })
                  .join('')
          }
        </div>
      </div>
    `;

    this.container.querySelector('#btn-toggle-log')?.addEventListener('click', () => {
      this.isCollapsed = !this.isCollapsed;
      this.render(data);
    });
  }
}
