import type { PlayerAppearance } from '@boardgamers/protocol';
import { tallyPowerPoints, type PowerTally } from '../../engine/src/phases/electors.js';
import { churchInfluenceVotes, votesBreakdown } from '../../engine/src/phases/emperor-election.js';
import type { SpaceSelectionTarget } from '../../engine/src/targets.js';
import {
  getContrastTextColor,
  getPlayerHex,
  getPlayerSymbolPath,
  renderPlayerSymbolHtml
} from './appearance.js';
import { resolveViewerAssetUrl } from './asset-url.js';
import baronTowerUrl from './assets/baron-tower.png';
import coupleTowersUrl from './assets/couple-towers.png';
import type { BoardContextAction } from './board-context-actions.js';
import { attachBoardZoom, type BoardZoomControls } from './board-zoom.js';
import {
  getCardUIData,
  getElectorateShortName,
  getPhaseSummary,
  getPhaseTitle,
  getPrivilegeDescription
} from './constants.js';
import electorateOutlinesJson from './electorate-outlines.json';
import { t } from './i18n.js';
import type { MessageKey } from './locales/en.js';
import type { SoundCue } from './audio.js';
import type { BoardStateDiff } from './recap.js';
import { formatLogMessage } from './components/log.js';
import { BOARD_HEIGHT, BOARD_WIDTH, getRegionById, getSpaceRegion, getThroneRegion, REGIONS } from './regions.js';
import type { Aristocrat, City, ElectorateId, GameData, Knight, RegionData } from './types.js';

export type { SpaceSelectionTarget };

export type SpaceClickHandler = (target: SpaceSelectionTarget) => void;

/**
 * What a board-targeting callback receives once the player clicks a highlighted space.
 * A type alias (not an interface) so it stays assignable to a move's `targetData: Record<string, unknown>`.
 */
export type BoardTarget = {
  electorate?: ElectorateId;
  spaceIndex?: number;
  spaceType?: SpaceSelectionTarget['spaceType'];
  isElectorSlot: boolean;
  isEmperor: boolean;
};

export type BoardTargetCallback = (target: BoardTarget) => void;

export interface BoardRenderOptions {
  colorBlind?: boolean;
  bgs?: PlayerAppearance;
}

/** Outline of each electorate (banner + painted map), in board pixels. */
const ELECTORATE_OUTLINES = electorateOutlinesJson as unknown as Partial<Record<ElectorateId, [number, number][]>>;

/** Horizontal shift (board units) applied to city tiles relative to their region centroid. */
const CITY_OFFSET_X = 10;

/** Exact board-pixel bounding boxes for the framed Phase IV ("IIII") privilege icon squares. */
const PRIVILEGE_ICON_BOXES: Partial<Record<ElectorateId, { x: number; y: number; width: number; height: number }>> = {
  trier: { x: 391, y: 247, width: 63, height: 67 },
  koln: { x: 677, y: 248, width: 64, height: 67 },
  rhein: { x: 162, y: 558, width: 64, height: 67 },
  brandenburg: { x: 790, y: 558, width: 63, height: 67 }
};

/** Hover time before a phase summary appears, and the window for chaining to the next row. */
const PHASE_TOOLTIP_DELAY_MS = 1000;
const PHASE_TOOLTIP_CHAIN_MS = 300;
const PHASE_IMAGE_WIDTH = 1248;
const PHASE_SCALE = BOARD_WIDTH / PHASE_IMAGE_WIDTH;
const PHASE_TRACK_X = 26;
const PHASE_TRACK_WIDTH = 233;
const PHASE_ROWS: { phase: GameData['phase']; top: number; bottom: number }[] = [
  { phase: 'phase_1_income', top: 96, bottom: 137 },
  { phase: 'phase_2_aging', top: 137, bottom: 179 },
  { phase: 'phase_3_descendants', top: 179, bottom: 224 },
  { phase: 'phase_4_actions', top: 224, bottom: 268 },
  { phase: 'phase_5_new_electors', top: 268, bottom: 310 },
  { phase: 'phase_6_elect_emperor', top: 310, bottom: 369 },
  { phase: 'phase_7_emperor_action', top: 369, bottom: 416 },
  { phase: 'phase_8_end_of_round', top: 416, bottom: 501 }
];

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch]!);
}

export class BoardRenderer {
  private container: HTMLElement;
  private boardWrapper!: HTMLElement;
  private imgEl!: HTMLImageElement;
  private svgEl!: SVGSVGElement;
  private tooltipEl!: HTMLElement;
  private actionMenuEl!: HTMLElement;
  private calloutEl!: HTMLElement;
  private calloutTimer?: number;
  private fxClearTimer?: number;
  private zoomControls!: BoardZoomControls;
  private selectableSpaces: Map<string, SpaceSelectionTarget> = new Map();
  private onSpaceClick?: SpaceClickHandler;
  private privilegeTriggers: Set<ElectorateId> = new Set();
  private onPrivilegeClick?: (electorateId: ElectorateId) => void;
  private contextActionProvider?: (region: RegionData) => BoardContextAction[];
  private onContextActionExecute?: (action: BoardContextAction) => void;
  private onSoundCue?: (cue: SoundCue) => void;
  private contextMenuRegionId: string | null = null;
  private currentState?: GameData;
  private renderOptions: BoardRenderOptions = {};
  private phaseTooltipTimer?: number;
  private phaseTooltipCleanup?: () => void;
  private phaseTooltipOpen = false;
  private phaseTooltipClosedAt = -Infinity;
  private pinnedRegionId: string | null = null;
  private docClickHandler: (event: MouseEvent) => void;
  private docKeyHandler: (event: KeyboardEvent) => void;

  constructor(container: HTMLElement) {
    this.container = container;
    this.docClickHandler = (event: MouseEvent) => {
      const node = event.target as Node;
      if (this.contextMenuRegionId && !this.actionMenuEl.contains(node)) {
        this.closeContextMenu();
      }
      if (this.pinnedRegionId && !this.boardWrapper.contains(node)) {
        this.pinnedRegionId = null;
        this.hideTooltip();
      }
    };
    this.docKeyHandler = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && this.contextMenuRegionId) {
        this.closeContextMenu();
      }
    };
    this.createDom();
    document.addEventListener('click', this.docClickHandler);
    document.addEventListener('keydown', this.docKeyHandler);
  }

  public destroy(): void {
    this.cancelPhaseTooltip();
    this.closeContextMenu();
    this.clearActionCallout();
    if (this.fxClearTimer !== undefined) {
      window.clearTimeout(this.fxClearTimer);
      this.fxClearTimer = undefined;
    }
    document.removeEventListener('click', this.docClickHandler);
    document.removeEventListener('keydown', this.docKeyHandler);
  }

  private createDom(): void {
    this.container.innerHTML = '';
    this.container.className = 'board-container';

    const boardWrapper = document.createElement('div');
    boardWrapper.className = 'board-wrapper';
    this.boardWrapper = boardWrapper;

    // Board background image (loaded alongside viewer bundle via resolveViewerAssetUrl)
    const img = document.createElement('img');
    img.src = resolveViewerAssetUrl('board.webp');
    img.alt = t('game.boardAlt');
    img.className = 'board-image';
    img.width = BOARD_WIDTH;
    img.height = BOARD_HEIGHT;
    img.draggable = false;
    this.imgEl = img;

    // SVG Overlay
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}`);
    svg.setAttribute('class', 'board-svg-overlay');
    this.svgEl = svg;

    // Hover / Tap Tooltip
    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'board-tooltip';
    this.tooltipEl.style.display = 'none';

    // Contextual Phase IV board-action popover
    this.actionMenuEl = document.createElement('div');
    this.actionMenuEl.className = 'board-action-menu';
    this.actionMenuEl.setAttribute('role', 'menu');
    this.actionMenuEl.style.display = 'none';

    // Temporary floating action callout banner (non-blocking)
    this.calloutEl = document.createElement('div');
    this.calloutEl.className = 'board-action-callout';
    this.calloutEl.setAttribute('role', 'status');
    this.calloutEl.setAttribute('aria-live', 'polite');
    this.calloutEl.style.display = 'none';

    // Only the canvas is zoomed; tooltip, action menu & callout stay outside it to keep normal size.
    const canvas = document.createElement('div');
    canvas.className = 'board-canvas';
    canvas.append(img, svg);

    boardWrapper.append(canvas, this.tooltipEl, this.actionMenuEl, this.calloutEl);
    this.zoomControls = attachBoardZoom(boardWrapper, canvas, (dragged) => {
      // Tooltips must not stay behind while their space moves away. Touch opens some on
      // contact, before they are pinned, and sends no mouseleave, so drags close those too.
      if (!this.pinnedRegionId && !dragged) return;
      this.pinnedRegionId = null;
      this.hideTooltip();
    });
    this.container.append(boardWrapper, this.zoomControls.toolbar);
  }

  /**
   * Dims the rows of the "Playing a turn" scroll on the left of the board, leaving the
   * current phase's row undimmed and framed. Outside phases I–VIII every row is dimmed.
   */
  private createPhaseTrackLayer(phase: GameData['phase']): SVGGElement {
    const ns = 'http://www.w3.org/2000/svg';
    const group = document.createElementNS(ns, 'g');
    group.setAttribute('class', 'phase-track-layer');
    group.setAttribute('pointer-events', 'none');

    const activeIndex = PHASE_ROWS.findIndex((row) => row.phase === phase);
    PHASE_ROWS.forEach((row, i) => {
      const rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', String(PHASE_TRACK_X * PHASE_SCALE));
      rect.setAttribute('y', String(row.top * PHASE_SCALE));
      rect.setAttribute('width', String(PHASE_TRACK_WIDTH * PHASE_SCALE));
      rect.setAttribute('height', String((row.bottom - row.top) * PHASE_SCALE));
      rect.setAttribute('rx', String(4 * PHASE_SCALE));
      rect.setAttribute('class', i === activeIndex ? 'phase-row is-active' : 'phase-row');
      // Rows take hover even though the layer ignores the mouse, so every phase shows its summary.
      rect.setAttribute('pointer-events', 'all');
      const html = this.getPhaseDescription(row.phase, i === activeIndex);
      rect.addEventListener('mouseenter', (e) => {
        if (this.pinnedRegionId) return;
        this.cancelPhaseTooltip();
        // Gliding straight from one row's open tooltip to the next shows it at once.
        if (performance.now() - this.phaseTooltipClosedAt < PHASE_TOOLTIP_CHAIN_MS) {
          this.showTooltipHtml(html, e);
          this.phaseTooltipOpen = true;
          return;
        }
        let last = e;
        const track = (ev: MouseEvent) => { last = ev; };
        rect.addEventListener('mousemove', track);
        this.phaseTooltipTimer = window.setTimeout(() => {
          rect.removeEventListener('mousemove', track);
          this.phaseTooltipTimer = undefined;
          if (!rect.isConnected) return;
          this.showTooltipHtml(html, last);
          this.phaseTooltipOpen = true;
        }, PHASE_TOOLTIP_DELAY_MS);
        this.phaseTooltipCleanup = () => rect.removeEventListener('mousemove', track);
      });
      rect.addEventListener('mousemove', (e) => {
        if (this.phaseTooltipOpen && !this.pinnedRegionId) this.moveTooltip(e);
      });
      rect.addEventListener('mouseleave', () => {
        if (this.phaseTooltipOpen) this.phaseTooltipClosedAt = performance.now();
        this.cancelPhaseTooltip();
        if (!this.pinnedRegionId) this.hideTooltip();
      });
      rect.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = `phase:${row.phase}`;
        if (this.pinnedRegionId === key) {
          this.pinnedRegionId = null;
          this.hideTooltip();
        } else {
          this.cancelPhaseTooltip();
          this.pinnedRegionId = key;
          this.showTooltipHtml(html, e);
        }
      });
      group.appendChild(rect);
    });
    return group;
  }

  /**
   * Builds a heraldic parchment tally plaque with pointed shield badges (shared by
   * Electorate Power Points and Imperial Throne Election Votes).
   */
  private createHeraldicPlaque(
    data: GameData,
    entries: { player: number; value: number }[],
    options: {
      x: number;
      y: number;
      centered?: boolean;
      pinKey: string;
      tooltipHtml: string;
      dataAttr: [string, string];
    }
  ): SVGGElement {
    const ns = 'http://www.w3.org/2000/svg';
    const colorBlind = this.renderOptions.colorBlind === true;
    const badgeW = colorBlind ? 32 : 22;
    const badgeH = 15;
    const gap = 4;
    const padX = 5;
    const pillH = 21;

    const pillW = padX * 2 + entries.length * badgeW + Math.max(0, entries.length - 1) * gap;
    const pillX = options.centered ? options.x - pillW / 2 : options.x;
    const pillY = options.y;

    const pillGroup = document.createElementNS(ns, 'g');
    pillGroup.setAttribute('class', 'power-tally-pill');
    pillGroup.setAttribute(options.dataAttr[0], options.dataAttr[1]);
    pillGroup.style.cursor = 'help';

    const bg = document.createElementNS(ns, 'rect');
    bg.setAttribute('x', String(pillX));
    bg.setAttribute('y', String(pillY));
    bg.setAttribute('width', String(pillW));
    bg.setAttribute('height', String(pillH));
    // Warm board-art colours stay the same in both UI themes, like the map itself.
    bg.setAttribute('rx', '2');
    bg.setAttribute('fill', '#f0dfb8');
    bg.setAttribute('stroke', '#795735');
    bg.setAttribute('stroke-width', '0.8');
    pillGroup.appendChild(bg);

    const inset = document.createElementNS(ns, 'rect');
    inset.setAttribute('x', String(pillX + 1.5));
    inset.setAttribute('y', String(pillY + 1.5));
    inset.setAttribute('width', String(pillW - 3));
    inset.setAttribute('height', String(pillH - 3));
    inset.setAttribute('rx', '1');
    inset.setAttribute('fill', 'none');
    inset.setAttribute('stroke', '#fff3d4');
    inset.setAttribute('stroke-width', '0.7');
    inset.setAttribute('pointer-events', 'none');
    pillGroup.appendChild(inset);

    const topScore = entries[0]?.value ?? 0;
    const isClearLeader = entries.filter((entry) => entry.value === topScore).length === 1;

    entries.forEach((entry, idx) => {
      const bx = pillX + padX + idx * (badgeW + gap);
      const by = pillY + (pillH - badgeH) / 2;
      const hex = getPlayerHex(data, entry.player, this.renderOptions.bgs);
      const fg = getContrastTextColor(hex);
      const isLeader = isClearLeader && idx === 0;

      const chip = document.createElementNS(ns, 'path');
      chip.setAttribute(
        'd',
        `M ${bx} ${by} H ${bx + badgeW} V ${by + badgeH - 4} L ${bx + badgeW / 2} ${by + badgeH} L ${bx} ${by + badgeH - 4} Z`
      );
      chip.setAttribute('fill', hex);
      chip.setAttribute('stroke', isLeader ? '#c59a43' : '#65492e');
      chip.setAttribute('stroke-width', isLeader ? '1.8' : '0.7');
      chip.setAttribute('stroke-linejoin', 'round');
      pillGroup.appendChild(chip);

      if (colorBlind) {
        const icon = document.createElementNS(ns, 'path');
        icon.setAttribute('d', getPlayerSymbolPath(entry.player, this.renderOptions.bgs));
        icon.setAttribute('fill', fg);
        icon.setAttribute('transform', `translate(${bx + 3.5}, ${by + 2.5}) scale(${10 / 24})`);
        icon.setAttribute('pointer-events', 'none');
        pillGroup.appendChild(icon);
      }

      const num = document.createElementNS(ns, 'text');
      num.setAttribute('x', String(colorBlind ? bx + badgeW - 9 : bx + badgeW / 2));
      num.setAttribute('y', String(by + badgeH / 2 - 0.5));
      num.setAttribute('text-anchor', 'middle');
      num.setAttribute('dominant-baseline', 'middle');
      num.setAttribute('fill', fg);
      num.setAttribute('font-size', '11');
      num.setAttribute('font-weight', '700');
      num.setAttribute('font-family', 'Georgia, "Times New Roman", serif');
      num.setAttribute('pointer-events', 'none');
      num.textContent = String(entry.value);
      pillGroup.appendChild(num);
    });

    pillGroup.addEventListener('mouseenter', (e) => {
      if (!this.pinnedRegionId && !this.contextMenuRegionId) this.showTooltipHtml(options.tooltipHtml, e);
    });
    pillGroup.addEventListener('mousemove', (e) => {
      if (!this.pinnedRegionId && !this.contextMenuRegionId) this.moveTooltip(e);
    });
    pillGroup.addEventListener('mouseleave', () => {
      if (!this.pinnedRegionId && !this.contextMenuRegionId) this.hideTooltip();
    });
    pillGroup.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closeContextMenu();
      if (this.pinnedRegionId === options.pinKey) {
        this.pinnedRegionId = null;
        this.hideTooltip();
      } else {
        this.pinnedRegionId = options.pinKey;
        this.showTooltipHtml(options.tooltipHtml, e);
      }
    });

    return pillGroup;
  }

  /**
   * Renders parchment plaques of heraldic Power Points (PP) counters on each open electorate
   * with pieces, plus the Imperial Election Votes plaque at the base of the Imperial Throne.
   */
  private createPowerTallyLayer(data: GameData): SVGGElement {
    const ns = 'http://www.w3.org/2000/svg';
    const group = document.createElementNS(ns, 'g');
    group.setAttribute('class', 'power-tally-layer');

    // 1. Electorate Power Points (PP)
    for (const [electorateId, electorate] of Object.entries(data.electorates) as [
      ElectorateId,
      GameData['electorates'][ElectorateId]
    ][]) {
      if (electorate.isClosed) continue;
      const tallies = tallyPowerPoints(electorate, data.emperorPlayer, data.players.length);
      if (tallies.length === 0) continue;

      const outline = ELECTORATE_OUTLINES[electorateId];
      const privReg = getSpaceRegion(electorateId, 'privilege');
      const elecReg = getSpaceRegion(electorateId, 'elector');
      if (!outline || (!privReg && !elecReg)) continue;

      const outlineMinX = Math.min(...outline.map(([x]) => x));
      const bannerBottomY = Math.max(
        ...[privReg, elecReg].filter(Boolean).flatMap((r) => r!.points.map(([, y]) => y))
      );

      group.appendChild(
        this.createHeraldicPlaque(
          data,
          tallies.map((entry) => ({ player: entry.player, value: entry.points })),
          {
            x: outlineMinX + 8,
            y: bannerBottomY - 2,
            pinKey: `power:${electorateId}`,
            tooltipHtml: this.getPowerTallyTooltipHtml(data, electorateId, tallies),
            dataAttr: ['data-power-electorate', electorateId]
          }
        )
      );
    }

    // 2. Imperial Throne Election Votes plaque
    const voteRows = data.players
      .filter((p) => !p.dropped)
      .map((p) => ({ player: p.id, breakdown: votesBreakdown(data, p.id) }))
      .filter((row) => row.breakdown.total > 0)
      .sort((a, b) => {
        if (b.breakdown.total !== a.breakdown.total) return b.breakdown.total - a.breakdown.total;
        if (a.player === data.emperorPlayer) return -1;
        if (b.player === data.emperorPlayer) return 1;
        if (a.player === data.rivalPlayer) return -1;
        if (b.player === data.rivalPlayer) return 1;
        return a.player - b.player;
      });

    const throneReg = getThroneRegion();
    if (voteRows.length > 0 && throneReg) {
      group.appendChild(
        this.createHeraldicPlaque(
          data,
          voteRows.map((row) => ({ player: row.player, value: row.breakdown.total })),
          {
            x: throneReg.centroid.x,
            y: 178,
            centered: true,
            pinKey: 'votes:emperor',
            tooltipHtml: this.getEmperorVotesTooltipHtml(data, voteRows),
            dataAttr: ['data-votes-tally', 'emperor']
          }
        )
      );
    }

    return group;
  }

  private getEmperorVotesTooltipHtml(
    data: GameData,
    voteRows: { player: number; breakdown: ReturnType<typeof votesBreakdown> }[]
  ): string {
    const colorBlind = this.renderOptions.colorBlind === true;
    const rows = voteRows
      .map(({ player: seat, breakdown }) => {
        const player = data.players[seat];
        const hex = getPlayerHex(data, seat, this.renderOptions.bgs);
        const symbol = renderPlayerSymbolHtml(seat, hex, colorBlind, this.renderOptions.bgs);
        const items: { label: string; pts: number; crossed?: boolean }[] = [];

        for (const [eId, electorate] of Object.entries(data.electorates) as [
          ElectorateId,
          GameData['electorates'][ElectorateId]
        ][]) {
          if (electorate.isClosed || electorate.elector?.player !== seat) continue;
          const isExcomm = data.excommunicatedElectorate === eId;
          const baseVotes = eId === 'bohemia' ? 2 : 1;
          items.push({
            label: getElectorateShortName(eId),
            pts: isExcomm ? 0 : baseVotes,
            crossed: isExcomm
          });
          if (data.churchInfluenceElectorate === eId) {
            const extra = churchInfluenceVotes(electorate);
            if (extra > 0) {
              items.push({
                label: getCardUIData('church_influence').name,
                pts: extra
              });
            }
          }
        }

        if (breakdown.pope > 0) {
          items.push({ label: getCardUIData('pope').name, pts: breakdown.pope });
        }

        const itemsHtml = items
          .map(
            (item) => `
              <li class="tooltip-power-item${item.crossed ? ' tooltip-privilege-used' : ''}">
                <span>${escapeHtml(item.label)}</span>
                <span class="tooltip-power-item-pts">${item.crossed ? '0' : `+${item.pts}`}</span>
              </li>
            `
          )
          .join('');

        const playerName = player?.name ?? t('common.playerFallback', { num: seat + 1 });
        const roleTag =
          seat === data.emperorPlayer
            ? ' 👑'
            : seat === data.rivalPlayer
              ? ' ⚔️'
              : '';
        const totalLabel =
          breakdown.total === 1
            ? t('board.votes.single')
            : t('board.votes.plural', { votes: breakdown.total });

        return `
          <li class="tooltip-power-row">
            <div class="tooltip-power-header">
              <span class="tooltip-power-dot" style="background: ${hex};"></span>
              ${symbol}
              <span class="tooltip-power-name">${escapeHtml(playerName)}${roleTag}</span>
              <strong class="tooltip-power-total">${escapeHtml(totalLabel)}</strong>
            </div>
            <ul class="tooltip-power-details">${itemsHtml}</ul>
          </li>
        `;
      })
      .join('');

    const emperorName =
      data.players[data.emperorPlayer]?.name ??
      t('common.playerFallback', { num: data.emperorPlayer + 1 });

    return `
      <div class="tooltip-title">🗳️ ${escapeHtml(t('board.votes.title'))}</div>
      <ul class="tooltip-power-list">${rows}</ul>
      <div class="tooltip-prompt">${escapeHtml(t('board.votes.tieNote', { name: emperorName }))}</div>
    `;
  }

  private getPowerTallyTooltipHtml(
    data: GameData,
    electorateId: ElectorateId,
    tallies: PowerTally[]
  ): string {
    const title = t('board.power.title', { electorate: getElectorateShortName(electorateId) });
    const colorBlind = this.renderOptions.colorBlind === true;
    const rows = tallies
      .map((entry) => {
        const player = data.players[entry.player];
        const hex = getPlayerHex(data, entry.player, this.renderOptions.bgs);
        const symbol = renderPlayerSymbolHtml(entry.player, hex, colorBlind, this.renderOptions.bgs);
        const items: { label: string; pts: number }[] = [];
        const pushItem = (count: number, key: MessageKey, ptsEach = 1) => {
          if (count <= 0) return;
          const name = t(key);
          items.push({ label: count > 1 ? `${count} × ${name}` : name, pts: count * ptsEach });
        };
        pushItem(entry.details.couples, 'board.power.couples', 2);
        pushItem(entry.details.barons, 'board.power.barons', 1);
        pushItem(entry.details.knights, 'board.power.knights', 1);
        pushItem(entry.details.cities, 'board.power.cities', 1);
        pushItem(entry.details.empireCities, 'board.power.empireCities', 1);

        const itemsHtml = items
          .map(
            (item) => `
              <li class="tooltip-power-item">
                <span>${escapeHtml(item.label)}</span>
                <span class="tooltip-power-item-pts">+${item.pts}</span>
              </li>
            `
          )
          .join('');
        const playerName = player?.name ?? t('common.playerFallback', { num: entry.player + 1 });
        return `
          <li class="tooltip-power-row">
            <div class="tooltip-power-header">
              <span class="tooltip-power-dot" style="background: ${hex};"></span>
              ${symbol}
              <span class="tooltip-power-name">${escapeHtml(playerName)}</span>
              <strong class="tooltip-power-total">${escapeHtml(t('board.power.points', { points: entry.points }))}</strong>
            </div>
            <ul class="tooltip-power-details">${itemsHtml}</ul>
          </li>
        `;
      })
      .join('');

    const topScore = tallies[0]?.points ?? 0;
    const tiedCount = tallies.filter((entry) => entry.points === topScore).length;
    const emperorName =
      data.players[data.emperorPlayer]?.name ??
      t('common.playerFallback', { num: data.emperorPlayer + 1 });
    const tieNote =
      tiedCount > 1
        ? `<div class="tooltip-prompt">${escapeHtml(t('board.power.tieNote', { name: emperorName }))}</div>`
        : '';

    return `
      <div class="tooltip-title">⚔️ ${escapeHtml(title)}</div>
      <ul class="tooltip-power-list">${rows}</ul>
      ${tieNote}
    `;
  }

  /** Stops a pending phase tooltip and marks any open one as closed. */
  private cancelPhaseTooltip(): void {
    if (this.phaseTooltipTimer !== undefined) {
      window.clearTimeout(this.phaseTooltipTimer);
      this.phaseTooltipTimer = undefined;
    }
    this.phaseTooltipCleanup?.();
    this.phaseTooltipCleanup = undefined;
    this.phaseTooltipOpen = false;
  }

  public setSelectableSpaces(spaces: SpaceSelectionTarget[], onSelect: SpaceClickHandler): void {
    this.closeContextMenu();
    this.selectableSpaces.clear();
    for (const space of spaces) {
      this.selectableSpaces.set(space.id, space);
    }
    this.onSpaceClick = onSelect;
    this.updateHighlights();
  }

  public setSoundCallback(cb?: (cue: SoundCue) => void): void {
    this.onSoundCue = cb;
  }

  public setContextActionHandler(
    provider?: (region: RegionData) => BoardContextAction[],
    onExecute?: (action: BoardContextAction) => void
  ): void {
    this.contextActionProvider = provider;
    this.onContextActionExecute = onExecute;
    if (!provider) {
      this.closeContextMenu();
    }
  }

  public showActionCallout(summary: {
    icon: string;
    playerColor?: string;
    title: string;
    lines: string[];
  }): void {
    if (this.calloutTimer !== undefined) {
      window.clearTimeout(this.calloutTimer);
      this.calloutTimer = undefined;
    }
    const accent = summary.playerColor ? ` style="border-inline-start-color: ${summary.playerColor};"` : '';
    const dot = summary.playerColor
      ? `<span class="callout-dot" style="background: ${summary.playerColor};"></span>`
      : '';
    const linesHtml = summary.lines
      .slice(0, 2)
      .map((line) => `<div class="callout-line">${formatLogMessage(line)}</div>`)
      .join('');
    this.calloutEl.innerHTML = `
      <div class="callout-card"${accent}>
        <div class="callout-header">
          <span class="callout-icon" aria-hidden="true">${summary.icon}</span>
          ${dot}
          <strong class="callout-title">${escapeHtml(summary.title)}</strong>
        </div>
        ${linesHtml}
      </div>
    `;
    this.calloutEl.style.display = 'block';
    this.calloutTimer = window.setTimeout(() => {
      this.clearActionCallout();
    }, 4400);
  }

  public clearActionCallout(): void {
    if (this.calloutTimer !== undefined) {
      window.clearTimeout(this.calloutTimer);
      this.calloutTimer = undefined;
    }
    if (this.calloutEl) {
      this.calloutEl.style.display = 'none';
      this.calloutEl.innerHTML = '';
    }
  }

  /**
   * Plays SVG transition highlights, piece glide/pop animations, ripple rings,
   * and floating badges (`+10`, `-10`, `☠`, `💍`, `👑 +2`) for a board diff.
   */
  public playTransitionEffects(
    diff: BoardStateDiff,
    options: { persistentHighlights?: boolean } = {}
  ): void {
    if (this.fxClearTimer !== undefined) {
      window.clearTimeout(this.fxClearTimer);
      this.fxClearTimer = undefined;
    }
    this.svgEl.querySelector('.transition-fx-layer')?.remove();

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const ns = 'http://www.w3.org/2000/svg';
    const fxGroup = document.createElementNS(ns, 'g');
    fxGroup.setAttribute('class', 'transition-fx-layer');
    fxGroup.setAttribute('pointer-events', 'none');

    // 1. Highlight changed spaces
    for (const regionId of diff.changedRegions) {
      const reg = getRegionById(regionId);
      if (!reg) continue;
      const poly = document.createElementNS(ns, 'polygon');
      poly.setAttribute('points', reg.points.map(([x, y]) => `${x},${y}`).join(' '));
      poly.setAttribute(
        'class',
        options.persistentHighlights ? 'fx-changed-ring is-persistent' : 'fx-changed-ring'
      );
      fxGroup.appendChild(poly);
    }

    if (!reducedMotion) {
      // 2. Glide moved pieces smoothly from their prior space centroid to their new space
      for (const moved of diff.movedPieces) {
        const fromReg = getRegionById(moved.fromRegionId);
        const toReg = getRegionById(moved.toRegionId);
        const pieceEl = this.svgEl.querySelector<SVGGElement>(`[data-piece-id="${CSS.escape(moved.pieceId)}"]`);
        if (fromReg && toReg && pieceEl && typeof pieceEl.animate === 'function') {
          const dx = fromReg.centroid.x - toReg.centroid.x;
          const dy = fromReg.centroid.y - toReg.centroid.y;
          pieceEl.animate(
            [
              { transform: `translate(${dx}px, ${dy}px)` },
              { transform: 'translate(0px, 0px)' }
            ],
            { duration: 520, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        }
        if (toReg) {
          const ring = document.createElementNS(ns, 'circle');
          ring.setAttribute('cx', String(toReg.centroid.x));
          ring.setAttribute('cy', String(toReg.centroid.y));
          ring.setAttribute('r', '26');
          ring.setAttribute('class', 'fx-ripple-ring');
          fxGroup.appendChild(ring);
        }
      }

      // 3. Drop-in pop + gold ripple for newly placed pieces
      for (const regionId of diff.addedRegions) {
        const reg = getRegionById(regionId);
        const pieceEl = this.svgEl.querySelector<SVGGElement>(`[data-piece-region="${CSS.escape(regionId)}"]`);
        if (pieceEl && typeof pieceEl.animate === 'function') {
          pieceEl.style.transformBox = 'fill-box';
          pieceEl.style.transformOrigin = 'center';
          pieceEl.animate(
            [
              { transform: 'scale(0.58)', opacity: 0.2 },
              { transform: 'scale(1.09)', opacity: 1, offset: 0.65 },
              { transform: 'scale(1)', opacity: 1 }
            ],
            { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        }
        if (reg) {
          const ring = document.createElementNS(ns, 'circle');
          ring.setAttribute('cx', String(reg.centroid.x));
          ring.setAttribute('cy', String(reg.centroid.y));
          ring.setAttribute('r', '26');
          ring.setAttribute('class', 'fx-ripple-ring');
          fxGroup.appendChild(ring);
        }
      }

      // 4. Token-level pulse + colored halo for aging (+10) / de-aging (-10)
      for (const aged of diff.agedPieces) {
        const reg = getRegionById(aged.regionId);
        const pieceEl = this.svgEl.querySelector<SVGGElement>(`[data-piece-region="${CSS.escape(aged.regionId)}"]`);
        const isHeal = aged.delta < 0;
        if (pieceEl && typeof pieceEl.animate === 'function') {
          pieceEl.style.transformBox = 'fill-box';
          pieceEl.style.transformOrigin = 'center';
          pieceEl.animate(
            isHeal
              ? [
                  { transform: 'scale(1)', filter: 'url(#piece-shadow) brightness(1)' },
                  { transform: 'scale(1.16)', filter: 'url(#piece-shadow) brightness(1.35)', offset: 0.45 },
                  { transform: 'scale(1)', filter: 'url(#piece-shadow) brightness(1)' }
                ]
              : [
                  { transform: 'scale(1)', filter: 'url(#piece-shadow) saturate(1)' },
                  { transform: 'scale(0.9)', filter: 'url(#piece-shadow) sepia(0.75) brightness(0.82)', offset: 0.45 },
                  { transform: 'scale(1)', filter: 'url(#piece-shadow) saturate(1)' }
                ],
            { duration: 640, easing: 'ease-in-out' }
          );
        }
        if (reg) {
          const ring = document.createElementNS(ns, 'circle');
          ring.setAttribute('cx', String(reg.centroid.x));
          ring.setAttribute('cy', String(reg.centroid.y));
          ring.setAttribute('r', '26');
          ring.setAttribute('class', `fx-ripple-ring ${isHeal ? 'tone-green' : 'tone-red'}`);
          fxGroup.appendChild(ring);
        }
      }

      // 5. Marriage / Foreign Princess Baron -> Couple flip pop + pink ring
      for (const regionId of diff.marriedRegions) {
        const reg = getRegionById(regionId);
        const pieceEl = this.svgEl.querySelector<SVGGElement>(`[data-piece-region="${CSS.escape(regionId)}"]`);
        if (pieceEl && typeof pieceEl.animate === 'function') {
          pieceEl.style.transformBox = 'fill-box';
          pieceEl.style.transformOrigin = 'center';
          pieceEl.animate(
            [
              { transform: 'scaleX(1)' },
              { transform: 'scaleX(0.15) scaleY(1.08)', offset: 0.4 },
              { transform: 'scaleX(1.08) scaleY(1.04)', offset: 0.75 },
              { transform: 'scale(1)' }
            ],
            { duration: 540, easing: 'ease-in-out' }
          );
        }
        if (reg) {
          const ring = document.createElementNS(ns, 'circle');
          ring.setAttribute('cx', String(reg.centroid.x));
          ring.setAttribute('cy', String(reg.centroid.y));
          ring.setAttribute('r', '26');
          ring.setAttribute('class', 'fx-ripple-ring tone-pink');
          fxGroup.appendChild(ring);
        }
      }
    }

    // 4. Floating badges (+10, -10, ☠, 💍, 👑 +2, 🏰, ↩)
    for (const badge of diff.floatingBadges) {
      const reg = getRegionById(badge.regionId);
      if (!reg) continue;
      const g = document.createElementNS(ns, 'g');
      g.setAttribute('class', `fx-float-badge tone-${badge.tone}${reducedMotion ? ' is-static' : ''}`);
      const cx = reg.centroid.x;
      const cy = Math.max(24, reg.centroid.y - 26);
      const pillW = Math.max(30, badge.text.length * 8 + 14);
      const pillH = 20;

      const bg = document.createElementNS(ns, 'rect');
      bg.setAttribute('x', String(cx - pillW / 2));
      bg.setAttribute('y', String(cy - pillH / 2));
      bg.setAttribute('width', String(pillW));
      bg.setAttribute('height', String(pillH));
      bg.setAttribute('rx', '10');
      bg.setAttribute('class', 'fx-float-badge-bg');

      const txt = document.createElementNS(ns, 'text');
      txt.setAttribute('x', String(cx));
      txt.setAttribute('y', String(cy + 1));
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('dominant-baseline', 'middle');
      txt.setAttribute('class', 'fx-float-badge-text');
      txt.textContent = badge.text;

      g.append(bg, txt);
      fxGroup.appendChild(g);
    }

    this.svgEl.appendChild(fxGroup);

    if (!options.persistentHighlights) {
      this.fxClearTimer = window.setTimeout(() => {
        fxGroup.remove();
        this.fxClearTimer = undefined;
      }, 1900);
    }
  }

  public closeContextMenu(): void {
    if (this.contextMenuRegionId) {
      this.svgEl
        ?.querySelectorAll('.space-polygon.is-context-selected')
        .forEach((el) => el.classList.remove('is-context-selected'));
    }
    this.contextMenuRegionId = null;
    if (this.actionMenuEl) {
      this.actionMenuEl.style.display = 'none';
      this.actionMenuEl.innerHTML = '';
    }
  }

  private openContextMenu(region: RegionData, actions: BoardContextAction[], e: MouseEvent): void {
    this.closeContextMenu();
    this.pinnedRegionId = null;
    this.hideTooltip();
    this.contextMenuRegionId = region.id;

    const poly = this.svgEl.querySelector<SVGPolygonElement>(
      `.space-polygon[data-region-id="${region.id}"]`
    );
    poly?.classList.add('is-context-selected');

    const title = this.getLocalizedRegionName(region);
    this.actionMenuEl.innerHTML = `
      <div class="board-action-menu-header">
        <span class="board-action-menu-title">${escapeHtml(title)}</span>
        <button type="button" class="board-action-menu-close" aria-label="${escapeHtml(t('board.menu.close'))}" title="${escapeHtml(t('board.menu.close'))}">✕</button>
      </div>
      <div class="board-action-menu-list">
        ${actions
          .map(
            (action, idx) => `
          <button type="button" role="menuitem" class="board-action-item tone-${action.tone}" data-action-idx="${idx}">
            <span class="board-action-icon" aria-hidden="true">${action.icon}</span>
            <span class="board-action-main">
              <span class="board-action-label">${escapeHtml(action.label)}</span>
              ${action.badge ? `<span class="board-action-badge">${escapeHtml(action.badge)}</span>` : ''}
            </span>
            <span class="board-action-cost">${escapeHtml(action.costLabel)}</span>
          </button>
        `
          )
          .join('')}
      </div>
    `;

    this.actionMenuEl.style.display = 'block';

    // Position beside click, clamped inside both viewport and board wrapper
    const wrapperBounds = this.boardWrapper.getBoundingClientRect();
    const menuWidth = this.actionMenuEl.offsetWidth || 240;
    const menuHeight = this.actionMenuEl.offsetHeight || 160;
    const margin = 10;

    let clientX = e.clientX + 14;
    let clientY = e.clientY - 12;
    if (clientX + menuWidth > Math.min(window.innerWidth, wrapperBounds.right) - margin) {
      clientX = e.clientX - menuWidth - 14;
    }
    if (clientY + menuHeight > Math.min(window.innerHeight, wrapperBounds.bottom) - margin) {
      clientY = Math.min(window.innerHeight, wrapperBounds.bottom) - menuHeight - margin;
    }

    const minX = Math.max(margin, wrapperBounds.left + margin);
    const maxX = Math.max(minX, Math.min(window.innerWidth, wrapperBounds.right) - menuWidth - margin);
    const minY = Math.max(margin, wrapperBounds.top + margin);
    const maxY = Math.max(minY, Math.min(window.innerHeight, wrapperBounds.bottom) - menuHeight - margin);

    clientX = Math.min(maxX, Math.max(minX, clientX));
    clientY = Math.min(maxY, Math.max(minY, clientY));

    this.actionMenuEl.style.left = `${Math.round(clientX - wrapperBounds.left)}px`;
    this.actionMenuEl.style.top = `${Math.round(clientY - wrapperBounds.top)}px`;

    this.actionMenuEl.querySelector('.board-action-menu-close')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.closeContextMenu();
    });

    this.actionMenuEl.querySelectorAll<HTMLButtonElement>('.board-action-item').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const idx = Number(btn.dataset.actionIdx);
        const action = actions[idx];
        this.closeContextMenu();
        if (action && this.onContextActionExecute) {
          this.onContextActionExecute(action);
        }
      });
    });
  }

  public clearSelectableSpaces(): void {
    this.selectableSpaces.clear();
    this.onSpaceClick = undefined;
    this.updateHighlights();
  }

  public setPrivilegeTriggers(
    electorates: ElectorateId[],
    onClick: (electorateId: ElectorateId) => void
  ): void {
    this.privilegeTriggers = new Set(electorates);
    this.onPrivilegeClick = onClick;
    this.updateHighlights();
  }

  public clearPrivilegeTriggers(): void {
    this.privilegeTriggers.clear();
    this.onPrivilegeClick = undefined;
    this.updateHighlights();
  }

  private isDirectPrivilegeActive(electorateId: ElectorateId): boolean {
    return this.selectableSpaces.size === 0 && Boolean(this.onPrivilegeClick) && this.privilegeTriggers.has(electorateId);
  }

  /**
   * Renders the framed Phase IV privilege icon overlays:
   * - Used privileges get a dimmed/crossed overlay directly on the IIII box.
   * - Active usable privileges get a single clickable gold trigger right on the IIII box.
   */
  private createPrivilegeIconLayer(data: GameData): SVGGElement {
    const ns = 'http://www.w3.org/2000/svg';
    const group = document.createElementNS(ns, 'g');
    group.setAttribute('class', 'privilege-icons-layer');

    for (const [electorateId, box] of Object.entries(PRIVILEGE_ICON_BOXES) as [
      ElectorateId,
      { x: number; y: number; width: number; height: number }
    ][]) {
      const electorate = data.electorates[electorateId];
      if (!electorate || electorate.isClosed) continue;

      if (electorate.privilegeUsed) {
        const usedGroup = document.createElementNS(ns, 'g');
        usedGroup.setAttribute('class', 'privilege-box-used');
        usedGroup.setAttribute('pointer-events', 'none');

        const shade = document.createElementNS(ns, 'rect');
        shade.setAttribute('x', String(box.x));
        shade.setAttribute('y', String(box.y));
        shade.setAttribute('width', String(box.width));
        shade.setAttribute('height', String(box.height));
        shade.setAttribute('rx', '4');
        shade.setAttribute('fill', 'rgba(35, 35, 42, 0.58)');
        usedGroup.appendChild(shade);

        const pad = 11;
        const line1 = document.createElementNS(ns, 'line');
        line1.setAttribute('x1', String(box.x + pad));
        line1.setAttribute('y1', String(box.y + pad));
        line1.setAttribute('x2', String(box.x + box.width - pad));
        line1.setAttribute('y2', String(box.y + box.height - pad));
        line1.setAttribute('stroke', 'rgba(248, 250, 252, 0.72)');
        line1.setAttribute('stroke-width', '3');
        line1.setAttribute('stroke-linecap', 'round');

        const line2 = document.createElementNS(ns, 'line');
        line2.setAttribute('x1', String(box.x + box.width - pad));
        line2.setAttribute('y1', String(box.y + pad));
        line2.setAttribute('x2', String(box.x + pad));
        line2.setAttribute('y2', String(box.y + box.height - pad));
        line2.setAttribute('stroke', 'rgba(248, 250, 252, 0.72)');
        line2.setAttribute('stroke-width', '3');
        line2.setAttribute('stroke-linecap', 'round');

        usedGroup.append(line1, line2);
        group.appendChild(usedGroup);
      }

      const privRegion = getSpaceRegion(electorateId, 'privilege');
      const trigger = document.createElementNS(ns, 'rect');
      trigger.setAttribute('x', String(box.x));
      trigger.setAttribute('y', String(box.y));
      trigger.setAttribute('width', String(box.width));
      trigger.setAttribute('height', String(box.height));
      trigger.setAttribute('rx', '4');
      trigger.setAttribute('data-privilege-trigger', electorateId);
      const isActive = this.isDirectPrivilegeActive(electorateId);
      trigger.setAttribute('class', isActive ? 'privilege-box-trigger is-active' : 'privilege-box-trigger');
      trigger.style.display = isActive ? '' : 'none';
      trigger.style.cursor = 'pointer';

      if (privRegion) {
        trigger.addEventListener('pointerenter', (e) => {
          if (e.pointerType !== 'touch' && this.isDirectPrivilegeActive(electorateId)) {
            this.onSoundCue?.('hover');
          }
          if (!this.pinnedRegionId) this.showTooltip(privRegion, e);
        });
        trigger.addEventListener('mousemove', (e) => {
          if (!this.pinnedRegionId) this.moveTooltip(e);
        });
        trigger.addEventListener('mouseleave', () => {
          if (!this.pinnedRegionId) this.hideTooltip();
        });
      }
      trigger.addEventListener('click', (e) => {
        if (!this.isDirectPrivilegeActive(electorateId) || !this.onPrivilegeClick) return;
        e.stopPropagation();
        this.pinnedRegionId = null;
        this.hideTooltip();
        this.onSoundCue?.('select');
        this.onPrivilegeClick(electorateId);
      });

      group.appendChild(trigger);
    }

    return group;
  }

  public render(data: GameData, options: BoardRenderOptions = {}): void {
    this.currentState = data;
    this.renderOptions = options;
    this.imgEl.alt = t('game.boardAlt');
    this.zoomControls.refreshLabels();

    // The phase rows are about to be replaced, so they will not get their mouseleave.
    if (this.phaseTooltipOpen || this.pinnedRegionId) {
      this.pinnedRegionId = null;
      this.hideTooltip();
    }
    this.closeContextMenu();
    this.cancelPhaseTooltip();
    this.svgEl.innerHTML = '';

    // Defs for filters and gradients
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    defs.innerHTML = `
      <filter id="piece-shadow" x="-30%" y="-30%" width="160%" height="160%">
        <feDropShadow dx="1" dy="2" stdDeviation="2" flood-color="#000" flood-opacity="0.6"/>
      </filter>
      <filter id="glow-gold" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="3" result="blur" />
        <feComponentTransfer in="blur" result="glow">
          <feFuncA type="linear" slope="2"/>
        </feComponentTransfer>
        <feMerge>
          <feMergeNode in="glow" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    `;
    this.svgEl.appendChild(defs);

    // 0. "Playing a turn" phase list: dim every row except the current phase.
    this.svgEl.appendChild(this.createPhaseTrackLayer(data.phase));

    // 1. Render Region Hitboxes & Highlights
    const regionsGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    regionsGroup.setAttribute('class', 'regions-layer');

    for (const region of REGIONS) {
      const isSelectable = this.selectableSpaces.has(region.id);
      const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      const pointsStr = region.points.map(([x, y]) => `${x},${y}`).join(' ');
      polygon.setAttribute('points', pointsStr);
      polygon.setAttribute('data-region-id', region.id);
      polygon.setAttribute('class', `space-polygon ${isSelectable ? 'is-selectable' : ''}`);

      if (isSelectable) {
        polygon.style.cursor = 'pointer';
      } else {
        polygon.setAttribute('fill', 'transparent');
        polygon.setAttribute('stroke', 'transparent');
      }

      // Mouse/pointer events (skipped while a tap-pinned tooltip or context menu is open)
      polygon.addEventListener('pointerenter', (e) => {
        const isSel = this.selectableSpaces.has(region.id);
        const isActionable =
          !isSel &&
          this.selectableSpaces.size === 0 &&
          Boolean(this.contextActionProvider && this.contextActionProvider(region).length > 0);
        if (isActionable) {
          polygon.style.cursor = 'pointer';
          polygon.classList.add('is-actionable-hover');
          polygon.removeAttribute('fill');
          polygon.removeAttribute('stroke');
        }
        if (e.pointerType !== 'touch' && (isSel || isActionable)) {
          this.onSoundCue?.('hover');
        }
        if (!this.pinnedRegionId && !this.contextMenuRegionId) this.showTooltip(region, e);
      });
      polygon.addEventListener('mousemove', (e) => {
        if (!this.pinnedRegionId && !this.contextMenuRegionId) this.moveTooltip(e);
      });
      polygon.addEventListener('mouseleave', () => {
        if (polygon.classList.contains('is-actionable-hover')) {
          polygon.classList.remove('is-actionable-hover');
          if (!this.selectableSpaces.has(region.id) && !polygon.classList.contains('is-context-selected')) {
            polygon.setAttribute('fill', 'transparent');
            polygon.setAttribute('stroke', 'transparent');
          }
        }
        if (!this.selectableSpaces.has(region.id)) {
          polygon.style.cursor = 'default';
        }
        if (!this.pinnedRegionId && !this.contextMenuRegionId) this.hideTooltip();
      });

      polygon.addEventListener('click', (e) => {
        if (this.selectableSpaces.has(region.id) && this.onSpaceClick) {
          this.pinnedRegionId = null;
          this.hideTooltip();
          this.onSoundCue?.('select');
          const target = this.selectableSpaces.get(region.id)!;
          this.onSpaceClick(target);
          return;
        }
        if (this.selectableSpaces.size === 0 && this.contextActionProvider && this.onContextActionExecute) {
          const contextActions = this.contextActionProvider(region);
          if (contextActions.length > 0) {
            e.stopPropagation();
            polygon.classList.remove('is-actionable-hover');
            if (this.contextMenuRegionId === region.id) {
              this.closeContextMenu();
            } else {
              this.onSoundCue?.('select');
              this.openContextMenu(region, contextActions, e);
            }
            return;
          }
        }
        this.closeContextMenu();
        // Tap-to-inspect on non-selectable spaces (mobile & desktop friendly)
        e.stopPropagation();
        if (this.pinnedRegionId === region.id) {
          this.pinnedRegionId = null;
          this.hideTooltip();
        } else {
          this.pinnedRegionId = region.id;
          this.showTooltip(region, e);
        }
      });

      regionsGroup.appendChild(polygon);
    }
    this.svgEl.appendChild(regionsGroup);

    // 2. Render Pieces Layer
    const piecesGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    piecesGroup.setAttribute('class', 'pieces-layer');

    // Throne / Emperor noble
    if (data.emperorNoble) {
      const throneReg = getThroneRegion();
      if (throneReg) {
        const pieceEl = this.createEmperorPiece(data.emperorNoble, throneReg.centroid.x, throneReg.centroid.y, throneReg.id);
        piecesGroup.appendChild(pieceEl);
      }
    }

    // Electorate pieces
    for (const [electorateId, electorate] of Object.entries(data.electorates) as [ElectorateId, GameData['electorates'][ElectorateId]][]) {
      // Elector slot
      if (electorate.elector) {
        const reg = getSpaceRegion(electorateId, 'elector');
        if (reg) {
          const nobleEl = this.createAristocratPiece(electorate.elector, reg.centroid.x, reg.centroid.y, true, reg.id);
          piecesGroup.appendChild(nobleEl);
        }
      }

      // Privilege region (Gray Eminence)
      const privReg = getSpaceRegion(electorateId, 'privilege');
      if (privReg && electorate.grayEminence) {
        const grayEl = this.createAristocratPiece(electorate.grayEminence, privReg.centroid.x - 18, privReg.centroid.y, false, privReg.id);
        piecesGroup.appendChild(grayEl);
      }

      // Aristocrat spaces
      electorate.aristocratSpaces.forEach((piece, idx) => {
        if (!piece) return;
        const reg = getSpaceRegion(electorateId, 'aristocrat', idx);
        if (!reg) return;

        if ('side' in piece) {
          const nobleEl = this.createAristocratPiece(piece as Aristocrat, reg.centroid.x, reg.centroid.y, false, reg.id);
          piecesGroup.appendChild(nobleEl);
        } else {
          const knightEl = this.createKnightPiece(piece as Knight, reg.centroid.x, reg.centroid.y, false, reg.id);
          piecesGroup.appendChild(knightEl);
        }
      });

      // City spaces
      electorate.citySpaces.forEach((city, idx) => {
        if (!city) return;
        const reg = getSpaceRegion(electorateId, 'city', idx);
        if (!reg) return;

        const cityEl = this.createCityPiece(city, reg.centroid.x - CITY_OFFSET_X, reg.centroid.y, reg.id);
        piecesGroup.appendChild(cityEl);
      });

      // Castle spaces
      electorate.castleSpaces.forEach((knight, idx) => {
        if (!knight) return;
        const reg = getSpaceRegion(electorateId, 'castle', idx);
        if (!reg) return;

        const knightEl = this.createKnightPiece(knight, reg.centroid.x, reg.centroid.y, true, reg.id);
        piecesGroup.appendChild(knightEl);
      });
    }

    this.svgEl.appendChild(piecesGroup);

    // 3. Framed Phase IV privilege icon triggers & used-privilege overlays
    this.svgEl.appendChild(this.createPrivilegeIconLayer(data));

    // 4. Compact Power Points (PP) tally pills per open electorate (with breakdown tooltip)
    this.svgEl.appendChild(this.createPowerTallyLayer(data));

    // Closed electorates overlay
    const closedGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    closedGroup.setAttribute('class', 'closed-electorates-layer');
    for (const [electorateId, electorate] of Object.entries(data.electorates) as [ElectorateId, GameData['electorates'][ElectorateId]][]) {
      if (!electorate.isClosed) continue;
      const electorateRegions = REGIONS.filter(region => region.id.startsWith(`${electorateId}-`));
      const outline = ELECTORATE_OUTLINES[electorateId];
      if (outline && electorateRegions.length > 0) {
        const closedHtml = `<div class="tooltip-desc">${escapeHtml(t('board.closedTooltip'))}</div>`;
        const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        polygon.setAttribute('points', outline.map(([x, y]) => `${x},${y}`).join(' '));
        polygon.setAttribute('fill', 'rgba(55, 55, 60, 0.62)');
        polygon.setAttribute('stroke', 'none');
        polygon.addEventListener('mouseenter', (e) => {
          if (!this.pinnedRegionId) this.showTooltipHtml(closedHtml, e);
        });
        polygon.addEventListener('mousemove', (e) => {
          if (!this.pinnedRegionId) this.moveTooltip(e);
        });
        polygon.addEventListener('mouseleave', () => {
          if (!this.pinnedRegionId) this.hideTooltip();
        });
        polygon.addEventListener('click', (e) => {
          e.stopPropagation();
          const key = `closed:${electorateId}`;
          if (this.pinnedRegionId === key) {
            this.pinnedRegionId = null;
            this.hideTooltip();
          } else {
            this.pinnedRegionId = key;
            this.showTooltipHtml(closedHtml, e);
          }
        });
        closedGroup.appendChild(polygon);

        const x = electorateRegions.reduce((sum, region) => sum + region.centroid.x, 0) / electorateRegions.length;
        const y = electorateRegions.reduce((sum, region) => sum + region.centroid.y, 0) / electorateRegions.length;
        const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        label.setAttribute('pointer-events', 'none');
        label.setAttribute('x', String(x));
        label.setAttribute('y', String(y));
        label.setAttribute('text-anchor', 'middle');
        label.setAttribute('dominant-baseline', 'middle');
        label.setAttribute('fill', '#f8fafc');
        label.setAttribute('stroke', '#0f172a');
        label.setAttribute('stroke-width', '4');
        label.setAttribute('paint-order', 'stroke');
        label.setAttribute('font-size', '16');
        label.setAttribute('font-weight', '800');
        label.textContent = t('board.closedLabel', {
          electorate: getElectorateShortName(electorateId)
        });
        closedGroup.appendChild(label);
      }
    }
    this.svgEl.appendChild(closedGroup);

    // Grey out Emperor Action regions after their round's action is complete.
    const completedActionsGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    completedActionsGroup.setAttribute('class', 'completed-emperor-actions-layer');
    completedActionsGroup.setAttribute('pointer-events', 'none');
    for (const region of REGIONS) {
      if (region.type !== 'emperor action') continue;
      const match = region.id.match(/^round-(\d+)$/);
      if (!match) continue;
      const actionRound = Number(match[1]);
      const completed = actionRound < data.round ||
        (actionRound === data.round && (data.phase === 'phase_8_end_of_round' || data.phase === 'game_ended'));
      if (!completed) continue;

      const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      polygon.setAttribute('points', region.points.map(([x, y]) => `${x},${y}`).join(' '));
      polygon.setAttribute('fill', 'rgba(55, 55, 60, 0.62)');
      polygon.setAttribute('stroke', 'none');
      completedActionsGroup.appendChild(polygon);
    }
    this.svgEl.appendChild(completedActionsGroup);
  }

  private updateHighlights(): void {
    const polygons = this.svgEl.querySelectorAll<SVGPolygonElement>('.space-polygon');
    polygons.forEach((poly) => {
      const regId = poly.getAttribute('data-region-id');
      if (!regId) return;

      const isSelectable = this.selectableSpaces.has(regId);
      if (isSelectable) {
        poly.classList.add('is-selectable');
        poly.removeAttribute('fill');
        poly.removeAttribute('stroke');
        poly.style.cursor = 'pointer';
      } else {
        poly.classList.remove('is-selectable');
        poly.setAttribute('fill', 'transparent');
        poly.setAttribute('stroke', 'transparent');
        poly.removeAttribute('stroke-width');
        poly.removeAttribute('stroke-dasharray');
        poly.style.cursor = 'default';
      }
    });

    const privTriggers = this.svgEl.querySelectorAll<SVGRectElement>('.privilege-box-trigger');
    privTriggers.forEach((trigger) => {
      const eId = trigger.getAttribute('data-privilege-trigger') as ElectorateId | null;
      const isActive = Boolean(eId && this.isDirectPrivilegeActive(eId));
      trigger.classList.toggle('is-active', isActive);
      trigger.style.display = isActive ? '' : 'none';
    });

    const pieceGlows = this.svgEl.querySelectorAll<SVGCircleElement>('.piece-selection-glow');
    pieceGlows.forEach((glow) => {
      const regId = glow.getAttribute('data-region-id');
      if (!regId) return;
      glow.style.display = this.selectableSpaces.has(regId) ? '' : 'none';
    });
  }

  // ==========================================
  // SVG Piece Component Generators
  // ==========================================

  private createSelectionGlow(regionId: string, x: number, y: number, radius: number): SVGCircleElement {
    const glow = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    glow.setAttribute('class', 'piece-selection-glow');
    glow.setAttribute('data-region-id', regionId);
    glow.setAttribute('cx', `${x}`);
    glow.setAttribute('cy', `${y}`);
    glow.setAttribute('r', `${radius}`);
    glow.style.display = this.selectableSpaces.has(regionId) ? '' : 'none';
    return glow;
  }

  /**
   * Renders a high-contrast player symbol badge when color-blind mode is enabled.
   */
  private createPlayerSymbolBadge(seat: number, cx: number, cy: number, radius: number): SVGGElement {
    const ns = 'http://www.w3.org/2000/svg';
    const badge = document.createElementNS(ns, 'g');
    badge.setAttribute('class', 'piece-symbol-badge');

    const bg = document.createElementNS(ns, 'circle');
    bg.setAttribute('cx', `${cx}`);
    bg.setAttribute('cy', `${cy}`);
    bg.setAttribute('r', `${radius}`);
    bg.setAttribute('fill', '#0f172a');
    bg.setAttribute('stroke', '#ffffff');
    bg.setAttribute('stroke-width', '1.5');
    badge.appendChild(bg);

    const pathD = getPlayerSymbolPath(seat, this.renderOptions.bgs);
    const scale = (radius * 1.25) / 24;
    const tx = cx - 12 * scale;
    const ty = cy - 12 * scale;
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', pathD);
    path.setAttribute('fill', '#ffffff');
    path.setAttribute('transform', `translate(${tx.toFixed(2)}, ${ty.toFixed(2)}) scale(${scale.toFixed(4)})`);
    badge.appendChild(path);

    return badge;
  }

  private createAristocratPiece(noble: Aristocrat, x: number, y: number, isElector: boolean, regionId: string): SVGElement {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', `piece aristocrat player-${noble.player} ${noble.side} ${isElector ? 'elector' : ''}`);
    g.setAttribute('data-piece-id', noble.id);
    if (regionId) g.setAttribute('data-piece-region', regionId);
    g.setAttribute('filter', 'url(#piece-shadow)');
    g.style.pointerEvents = 'none';

    const colorHex = getPlayerHex(this.currentState, noble.player, this.renderOptions.bgs);
    const textColor = getContrastTextColor(colorHex);

    g.appendChild(this.createSelectionGlow(regionId, x, y, 33));

    g.appendChild(
      this.createSquareTokenShape(
        x,
        y,
        colorHex,
        '#ffffff',
        2,
        17 * 1.5,
        noble.side === 'couple' ? 10 : 0
      )
    );

    const ageText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    ageText.setAttribute('x', `${x}`);
    ageText.setAttribute('y', `${y + 15}`);
    ageText.setAttribute('text-anchor', 'middle');
    ageText.setAttribute('font-weight', 'bold');
    ageText.setAttribute('font-size', '17');
    ageText.setAttribute('font-family', 'sans-serif');
    ageText.setAttribute('fill', textColor);
    ageText.textContent = `${noble.age}`;
    g.appendChild(ageText);

    g.appendChild(this.createTowerIcon(noble.side, x, y - 19, 16));

    if (this.renderOptions.colorBlind) {
      g.appendChild(this.createPlayerSymbolBadge(noble.player, x + 19, y - 19, 8.5));
    }

    return g;
  }

  private createEmperorPiece(noble: Aristocrat, x: number, y: number, regionId: string): SVGElement {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', 'piece emperor-throne');
    g.setAttribute('data-piece-id', noble.id);
    if (regionId) g.setAttribute('data-piece-region', regionId);
    g.setAttribute('filter', 'url(#piece-shadow)');
    g.style.pointerEvents = 'none';

    const colorHex = getPlayerHex(this.currentState, noble.player, this.renderOptions.bgs);
    const textColor = getContrastTextColor(colorHex);

    g.appendChild(this.createSelectionGlow(regionId, x, y, 37.5));

    g.appendChild(
      this.createSquareTokenShape(
        x,
        y,
        colorHex,
        '#fbbf24',
        2.5,
        19 * 1.5,
        noble.side === 'couple' ? 11 : 0
      )
    );

    g.appendChild(this.createTowerIcon(noble.side, x, y - 22, 18));

    const ageText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    ageText.setAttribute('x', `${x}`);
    ageText.setAttribute('y', `${y + 17}`);
    ageText.setAttribute('text-anchor', 'middle');
    ageText.setAttribute('font-weight', 'bold');
    ageText.setAttribute('font-size', '18');
    ageText.setAttribute('font-family', 'sans-serif');
    ageText.setAttribute('fill', textColor);
    ageText.textContent = `${noble.age}`;
    g.appendChild(ageText);

    if (this.renderOptions.colorBlind) {
      g.appendChild(this.createPlayerSymbolBadge(noble.player, x + 21, y - 21, 9));
    }

    return g;
  }

  private createTowerIcon(side: Aristocrat['side'], centerX: number, topY: number, height: number): SVGElement {
    const image = document.createElementNS('http://www.w3.org/2000/svg', 'image');
    const isCouple = side === 'couple';
    const width = height * (isCouple ? 32 / 24 : 15 / 24);
    image.setAttribute('href', isCouple ? coupleTowersUrl : baronTowerUrl);
    image.setAttribute('x', `${centerX - width / 2}`);
    image.setAttribute('y', `${topY}`);
    image.setAttribute('width', `${width}`);
    image.setAttribute('height', `${height}`);
    image.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    return image;
  }

  private createSquareTokenShape(
    x: number, y: number, fill: string, stroke: string, strokeWidth: number, size: number, cornerRadius = 0
  ): SVGElement {
    const square = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    square.setAttribute('x', `${x - size * 0.88}`);
    square.setAttribute('y', `${y - size * 0.88}`);
    square.setAttribute('width', `${size * 1.76}`);
    square.setAttribute('height', `${size * 1.76}`);
    if (cornerRadius > 0) {
      square.setAttribute('rx', `${cornerRadius}`);
    }
    square.setAttribute('fill', fill);
    square.setAttribute('stroke', stroke);
    square.setAttribute('stroke-width', `${strokeWidth}`);
    return square;
  }

  private createKnightPiece(knight: Knight, x: number, y: number, inCastle = false, regionId = ''): SVGElement {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', `piece knight player-${knight.player} ${inCastle ? 'in-castle' : ''}`);
    g.setAttribute('data-piece-id', knight.id);
    if (regionId) g.setAttribute('data-piece-region', regionId);
    g.setAttribute('filter', 'url(#piece-shadow)');
    g.style.pointerEvents = 'none';

    const colorHex = getPlayerHex(this.currentState, knight.player, this.renderOptions.bgs);

    if (regionId) {
      g.appendChild(this.createSelectionGlow(regionId, x, y, 24));
    }

    if (inCastle) {
      const castleBorder = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      castleBorder.setAttribute('cx', `${x}`);
      castleBorder.setAttribute('cy', `${y}`);
      castleBorder.setAttribute('r', '19');
      castleBorder.setAttribute('fill', 'none');
      castleBorder.setAttribute('stroke', '#78716c');
      castleBorder.setAttribute('stroke-width', '3');
      castleBorder.setAttribute('stroke-dasharray', '5 2');
      g.appendChild(castleBorder);
    }

    g.appendChild(this.createSquareTokenShape(x, y, colorHex, '#ffffff', 1.8, 17));
    g.appendChild(this.createTowerIcon('baron', x, y - 9, 14));

    if (this.renderOptions.colorBlind) {
      g.appendChild(this.createPlayerSymbolBadge(knight.player, x + 13, y - 13, 7.5));
    }

    return g;
  }

  private createCityPiece(city: City, x: number, y: number, regionId = ''): SVGElement {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', `piece city ${city.player === 'empire' ? 'empire-city' : `player-${city.player}`}`);
    g.setAttribute('data-piece-id', city.id);
    if (regionId) g.setAttribute('data-piece-region', regionId);
    g.setAttribute('filter', 'url(#piece-shadow)');
    g.style.pointerEvents = 'none';

    const isEmpire = city.player === 'empire';
    const emperorSeat = this.currentState?.emperorPlayer ?? 0;
    const colorHex = isEmpire
      ? '#f8fafc'
      : getPlayerHex(this.currentState, city.player as number, this.renderOptions.bgs);
    const strokeHex = isEmpire
      ? getPlayerHex(this.currentState, emperorSeat, this.renderOptions.bgs)
      : '#ffffff';

    if (regionId) {
      g.appendChild(this.createSelectionGlow(regionId, x, y, 28));
    }

    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', `${x - 21}`);
    rect.setAttribute('y', `${y - 14}`);
    rect.setAttribute('width', '42');
    rect.setAttribute('height', '28');
    rect.setAttribute('rx', '6');
    rect.setAttribute('fill', colorHex);
    rect.setAttribute('stroke', strokeHex);
    rect.setAttribute('stroke-width', isEmpire ? '2.5' : '1.8');
    g.appendChild(rect);

    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    icon.setAttribute('x', `${x}`);
    icon.setAttribute('y', `${y + 5}`);
    icon.setAttribute('text-anchor', 'middle');
    icon.setAttribute('font-size', '15');
    icon.textContent = isEmpire ? '🏛️' : '🏰';
    g.appendChild(icon);

    if (this.renderOptions.colorBlind && !isEmpire) {
      g.appendChild(this.createPlayerSymbolBadge(city.player as number, x + 17, y - 11, 7.5));
    }

    return g;
  }

  // ==========================================
  // Tooltip Handling (Viewport-Clamped)
  // ==========================================

  private showTooltip(region: RegionData, event: MouseEvent): void {
    this.showTooltipHtml(this.getSpaceDescription(region), event);
  }

  private showTooltipHtml(html: string, event: MouseEvent): void {
    this.tooltipEl.innerHTML = html;
    this.tooltipEl.style.display = 'block';
    this.moveTooltip(event);
  }

  private moveTooltip(event: MouseEvent): void {
    const wrapperBounds = this.boardWrapper.getBoundingClientRect();
    const tipWidth = this.tooltipEl.offsetWidth || 240;
    const tipHeight = this.tooltipEl.offsetHeight || 72;
    const margin = 8;
    const offset = 14;

    // Start to the bottom-right of pointer in viewport coordinates
    let clientX = event.clientX + offset;
    let clientY = event.clientY + offset;

    // Flip horizontally if overflowing the viewport or wrapper right edge
    const maxViewportX = window.innerWidth - tipWidth - margin;
    const maxWrapperX = wrapperBounds.right - tipWidth - margin;
    if (clientX > Math.min(maxViewportX, maxWrapperX)) {
      clientX = event.clientX - tipWidth - offset;
    }

    // Flip vertically if overflowing the viewport or wrapper bottom edge
    const maxViewportY = window.innerHeight - tipHeight - margin;
    const maxWrapperY = wrapperBounds.bottom - tipHeight - margin;
    if (clientY > Math.min(maxViewportY, maxWrapperY)) {
      clientY = event.clientY - tipHeight - offset;
    }

    // Final hard clamp inside both viewport and wrapper
    const minX = Math.max(margin, wrapperBounds.left + margin);
    const maxX = Math.max(minX, Math.min(window.innerWidth - tipWidth - margin, wrapperBounds.right - tipWidth - margin));
    const minY = Math.max(margin, wrapperBounds.top + margin);
    const maxY = Math.max(minY, Math.min(window.innerHeight - tipHeight - margin, wrapperBounds.bottom - tipHeight - margin));

    clientX = Math.min(maxX, Math.max(minX, clientX));
    clientY = Math.min(maxY, Math.max(minY, clientY));

    this.tooltipEl.style.left = `${Math.round(clientX - wrapperBounds.left)}px`;
    this.tooltipEl.style.top = `${Math.round(clientY - wrapperBounds.top)}px`;
  }

  private hideTooltip(): void {
    this.tooltipEl.style.display = 'none';
  }

  private formatPlayerRef(seat: number): string {
    const p = this.currentState?.players[seat];
    if (!p) return t('common.playerFallback', { num: seat + 1 });
    return p.name;
  }

  private getLocalizedRegionName(region: RegionData): string {
    if (region.id === 'throne') return t('board.throne.title');
    if (region.type === 'emperor action') {
      const round = region.id.match(/^round-(\d+)$/)?.[1];
      if (round) return t('board.region.emperorRound', { num: round });
      return region.name;
    }
    const parts = region.id.split('-');
    const eId = parts[0] as ElectorateId;
    const eName = getElectorateShortName(eId);
    if (region.id.includes('privilege')) return t('board.region.privilege', { electorate: eName });
    if (region.id.includes('elector')) return t('board.region.elector', { electorate: eName });
    if (region.id.includes('aristocrat') && parts[2]) {
      return t('board.region.aristocrat', { electorate: eName, num: parts[2] });
    }
    if (region.id.includes('city') && parts[2]) {
      return t('board.region.city', { electorate: eName, num: parts[2] });
    }
    if (region.id.includes('castle') && parts[2]) {
      return t('board.region.castle', { electorate: eName, num: parts[2] });
    }
    return region.name;
  }

  private getPhaseDescription(phase: GameData['phase'], isCurrent: boolean): string {
    const { title, icon } = getPhaseTitle(phase);
    const items = getPhaseSummary(phase).map((line) => `<li>${escapeHtml(line)}</li>`).join('');
    const current = isCurrent ? `<div class="tooltip-prompt">${escapeHtml(t('board.currentPhase'))}</div>` : '';
    return `
      <div class="tooltip-title">${icon} ${escapeHtml(title)}</div>
      <ul class="tooltip-desc tooltip-list">${items}</ul>
      ${current}
    `;
  }

  private getSpaceDescription(region: RegionData): string {
    const isSelectable = this.selectableSpaces.has(region.id);
    const isPrivilegeTrigger =
      !isSelectable &&
      region.id.endsWith('-privilege') &&
      this.isDirectPrivilegeActive(region.id.split('-')[0] as ElectorateId);
    const selectPrompt = isSelectable
      ? `<div class="tooltip-prompt">${escapeHtml(t('board.clickToSelect'))}</div>`
      : isPrivilegeTrigger
        ? `<div class="tooltip-prompt">${escapeHtml(t('board.clickToUsePrivilege'))}</div>`
        : '';
    const regionTitle = escapeHtml(this.getLocalizedRegionName(region));

    if (region.type === 'emperor action') {
      const round = Number(region.id.match(/^round-(\d+)$/)?.[1]);
      const rewardKey = (round >= 1 && round <= 5
        ? `board.emperorAction.round${round}`
        : 'board.emperorAction.default') as MessageKey;
      return `
        <div class="tooltip-title">👑 ${regionTitle}</div>
        <div class="tooltip-desc">${escapeHtml(t(rewardKey))}</div>
        ${selectPrompt}
      `;
    }

    if (region.id === 'throne') {
      const noble = this.currentState?.emperorNoble;
      const empPlayer = noble ? this.currentState?.players[noble.player] : null;
      const desc = noble && empPlayer
        ? t('board.throne.occupied', {
            kind: noble.side === 'couple' ? t('common.couple') : t('common.baron'),
            player: this.formatPlayerRef(empPlayer.id),
            age: noble.age
          })
        : t('board.throne.vacant');
      return `
        <div class="tooltip-title">👑 ${escapeHtml(t('board.throne.title'))}</div>
        <div class="tooltip-desc">${escapeHtml(desc)}</div>
        ${selectPrompt}
      `;
    }

    const parts = region.id.split('-');
    const eId = parts[0] as ElectorateId;
    const electorate = this.currentState?.electorates[eId];

    if (region.id.includes('privilege')) {
      const used = Boolean(electorate?.privilegeUsed);
      const description = getPrivilegeDescription(eId);
      return `
        <div class="tooltip-title">📜 ${regionTitle}</div>
        ${description ? `<div class="tooltip-desc${used ? ' tooltip-privilege-used' : ''}">${escapeHtml(description)}</div>` : ''}
        ${used ? `<div class="tooltip-privilege-status">${escapeHtml(t('board.privilege.used'))}</div>` : ''}
        ${selectPrompt}
      `;
    }

    if (region.id.includes('elector')) {
      const elector = electorate?.elector;
      const desc = elector
        ? t('board.elector.occupied', {
            player: this.formatPlayerRef(elector.player),
            kind: elector.side === 'couple' ? t('common.couple') : t('common.baron'),
            age: elector.age
          })
        : t('board.elector.empty');
      return `
        <div class="tooltip-title">👑 ${regionTitle}</div>
        <div class="tooltip-desc">${escapeHtml(desc)}</div>
        ${selectPrompt}
      `;
    }

    if (region.id.includes('aristocrat')) {
      const idx = parseInt(parts[2], 10) - 1;
      const piece = electorate?.aristocratSpaces[idx];
      let occupantStr = t('board.aristocrat.empty');
      if (piece) {
        if ('side' in piece) {
          occupantStr = t('board.aristocrat.noble', {
            player: this.formatPlayerRef(piece.player),
            kind: piece.side === 'couple' ? t('common.couple') : t('common.baron'),
            age: piece.age
          });
        } else {
          occupantStr = t('board.aristocrat.knight', {
            player: this.formatPlayerRef(piece.player)
          });
        }
      }
      return `
        <div class="tooltip-title">🏰 ${regionTitle}</div>
        <div class="tooltip-desc">${escapeHtml(occupantStr)}</div>
        ${selectPrompt}
      `;
    }

    if (region.id.includes('city')) {
      const idx = parseInt(parts[2], 10) - 1;
      const city = electorate?.citySpaces[idx];
      const onePp = `+${t('board.power.points', { points: 1 })}`;
      const rows: { label: string; badge: string }[] = [];
      let titleHtml = `🏙️ ${regionTitle}`;

      if (!city) {
        rows.push(
          { label: t('board.city.power'), badge: `⚔️ ${onePp}` },
          { label: t('board.city.income'), badge: '💰 +1' },
          { label: t('board.city.vpProgression'), badge: `⭐ +1 / +1 / +2` }
        );
      } else if (city.player === 'empire') {
        titleHtml = escapeHtml(t('board.city.imperial'));
        const empSeat = this.currentState?.emperorPlayer;
        const empName =
          empSeat !== undefined
            ? (this.currentState?.players[empSeat]?.name ?? t('common.theEmperor'))
            : t('common.theEmperor');
        rows.push({ label: `${t('board.city.power')} · ${empName}`, badge: `⚔️ ${onePp}` });
      } else {
        const ownerSeat = Number(city.player);
        const ownerHex = getPlayerHex(this.currentState, ownerSeat, this.renderOptions.bgs);
        const ownerName =
          this.currentState?.players[ownerSeat]?.name ?? t('common.playerFallback', { num: ownerSeat + 1 });
        titleHtml = `<span class="tooltip-power-dot" style="background: ${ownerHex}; display: inline-block; margin-inline-end: 6px;"></span>${escapeHtml(t('board.city.player', { player: ownerName }))}`;
        rows.push(
          { label: t('board.city.power'), badge: `⚔️ ${onePp}` },
          { label: t('board.city.income'), badge: '💰 +1' }
        );
        const elector = electorate?.elector;
        if (elector && elector.player !== ownerSeat) {
          const electorName =
            this.currentState?.players[elector.player]?.name ??
            t('common.playerFallback', { num: elector.player + 1 });
          rows.push({
            label: t('board.city.electorTax', { name: electorName }),
            badge: '💰 +1'
          });
        }
      }

      const listHtml = rows
        .map(
          (row) => `
            <li class="tooltip-power-item">
              <span>${escapeHtml(row.label)}</span>
              <span class="tooltip-power-item-pts">${escapeHtml(row.badge)}</span>
            </li>
          `
        )
        .join('');

      return `
        <div class="tooltip-title">${titleHtml}</div>
        <ul class="tooltip-power-details" style="padding-inline-start: 0; margin-top: 6px;">${listHtml}</ul>
        ${selectPrompt}
      `;
    }

    if (region.id.includes('castle')) {
      const idx = parseInt(parts[2], 10) - 1;
      const knight = electorate?.castleSpaces[idx];
      const desc = knight
        ? t('board.castle.occupied', { player: this.formatPlayerRef(knight.player) })
        : t('board.castle.empty');
      return `
        <div class="tooltip-title">🛡️ ${regionTitle}</div>
        <div class="tooltip-desc">${escapeHtml(desc)}</div>
        ${selectPrompt}
      `;
    }

    return `<div class="tooltip-title">${regionTitle}</div>${selectPrompt}`;
  }
}
