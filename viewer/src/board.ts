import boardImgUrl from '../pic153824.webp';
import baronTowerUrl from './assets/baron-tower.png';
import coupleTowersUrl from './assets/couple-towers.png';
import { attachBoardZoom } from './board-zoom.js';
import { ELECTORATE_SHORT_NAMES, PHASE_SUMMARIES, PHASE_TITLES, PLAYER_HEX, PRIVILEGE_DESCRIPTIONS } from './constants.js';
import electorateOutlinesJson from './electorate-outlines.json';
import { BOARD_HEIGHT, BOARD_WIDTH, getSpaceRegion, getThroneRegion, REGIONS } from './regions.js';
import type { Aristocrat, City, ElectorateId, GameData, Knight, RegionData } from './types.js';

export interface SpaceSelectionTarget {
  id: string; // Region ID e.g. 'trier-aristocrat-1'
  electorateId?: ElectorateId;
  spaceType?: 'elector' | 'privilege' | 'aristocrat' | 'city' | 'castle' | 'throne';
  spaceIndex?: number;
  label?: string;
}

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

/** Outline of each electorate (banner + painted map), in board pixels. */
const ELECTORATE_OUTLINES = electorateOutlinesJson as unknown as Partial<Record<ElectorateId, [number, number][]>>;

/** Horizontal shift (board units) applied to city tiles relative to their region centroid. */
const CITY_OFFSET_X = 10;

/**
 * Rows of the "Playing a turn" scroll, measured in pixels of the 1248×864 board image.
 * Scaled to the regions file's board size at render time (PHASE_SCALE).
 */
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

export class BoardRenderer {
  private container: HTMLElement;
  private svgEl!: SVGSVGElement;
  private tooltipEl!: HTMLElement;
  private selectableSpaces: Map<string, SpaceSelectionTarget> = new Map();
  private onSpaceClick?: SpaceClickHandler;
  private currentState?: GameData;
  private phaseTooltipTimer?: number;
  private phaseTooltipCleanup?: () => void;
  private phaseTooltipOpen = false;
  private phaseTooltipClosedAt = -Infinity;

  constructor(container: HTMLElement) {
    this.container = container;
    this.createDom();
  }

  private createDom(): void {
    this.container.innerHTML = '';
    this.container.className = 'board-container';

    const boardWrapper = document.createElement('div');
    boardWrapper.className = 'board-wrapper';

    // Board background image
    const img = document.createElement('img');
    img.src = boardImgUrl;
    img.alt = 'In the Shadow of the Emperor Game Board';
    img.className = 'board-image';
    img.width = BOARD_WIDTH;
    img.height = BOARD_HEIGHT;
    img.draggable = false;

    // SVG Overlay
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}`);
    svg.setAttribute('class', 'board-svg-overlay');
    this.svgEl = svg;

    // Hover Tooltip
    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'board-tooltip';
    this.tooltipEl.style.display = 'none';

    // Only the canvas is zoomed; the tooltip stays outside it to keep its normal size.
    const canvas = document.createElement('div');
    canvas.className = 'board-canvas';
    canvas.append(img, svg);

    boardWrapper.append(canvas, this.tooltipEl);
    this.container.append(boardWrapper, attachBoardZoom(boardWrapper, canvas));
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
        if (this.phaseTooltipOpen) this.moveTooltip(e);
      });
      rect.addEventListener('mouseleave', () => {
        if (this.phaseTooltipOpen) this.phaseTooltipClosedAt = performance.now();
        this.cancelPhaseTooltip();
        this.hideTooltip();
      });
      group.appendChild(rect);
    });
    return group;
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
    this.selectableSpaces.clear();
    for (const space of spaces) {
      this.selectableSpaces.set(space.id, space);
    }
    this.onSpaceClick = onSelect;
    this.updateHighlights();
  }

  public clearSelectableSpaces(): void {
    this.selectableSpaces.clear();
    this.onSpaceClick = undefined;
    this.updateHighlights();
  }

  public render(data: GameData): void {
    this.currentState = data;
    // The phase rows are about to be replaced, so they will not get their mouseleave.
    if (this.phaseTooltipOpen) this.hideTooltip();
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
        // Look (marching dashes, glow, pulse) comes from .space-polygon.is-selectable in styles.css.
        polygon.style.cursor = 'pointer';
      } else {
        polygon.setAttribute('fill', 'transparent');
        polygon.setAttribute('stroke', 'transparent');
      }

      // Mouse events
      polygon.addEventListener('mouseenter', (e) => this.showTooltip(region, e));
      polygon.addEventListener('mousemove', (e) => this.moveTooltip(e));
      polygon.addEventListener('mouseleave', () => this.hideTooltip());

      polygon.addEventListener('click', () => {
        if (this.selectableSpaces.has(region.id) && this.onSpaceClick) {
          const target = this.selectableSpaces.get(region.id)!;
          this.onSpaceClick(target);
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

      // Privilege region remains hoverable through its underlying board polygon.
      const privReg = getSpaceRegion(electorateId, 'privilege');
      if (privReg) {
        if (electorate.grayEminence) {
          const grayEl = this.createAristocratPiece(electorate.grayEminence, privReg.centroid.x - 18, privReg.centroid.y, false, privReg.id);
          piecesGroup.appendChild(grayEl);
        }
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

        // Shift left so the wider city tile sits correctly on the board art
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

    // Cover each closed electorate (banner + painted map area) with a single grey overlay and label it.
    // The outlines are traced from the board image by scripts/trace-electorate-outlines.py.
    // The overlay captures the mouse so the spaces underneath show no individual tooltips.
    const closedGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    closedGroup.setAttribute('class', 'closed-electorates-layer');
    for (const [electorateId, electorate] of Object.entries(data.electorates) as [ElectorateId, GameData['electorates'][ElectorateId]][]) {
      if (!electorate.isClosed) continue;
      const electorateRegions = REGIONS.filter(region => region.id.startsWith(`${electorateId}-`));
      const outline = ELECTORATE_OUTLINES[electorateId];
      if (outline && electorateRegions.length > 0) {
        const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        polygon.setAttribute('points', outline.map(([x, y]) => `${x},${y}`).join(' '));
        polygon.setAttribute('fill', 'rgba(55, 55, 60, 0.62)');
        polygon.setAttribute('stroke', 'none');
        polygon.addEventListener('mouseenter', (e) => this.showTooltipHtml(
          `<div class="tooltip-desc">This electorate is closed for this game</div>`, e));
        polygon.addEventListener('mousemove', (e) => this.moveTooltip(e));
        polygon.addEventListener('mouseleave', () => this.hideTooltip());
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
        label.textContent = `${ELECTORATE_SHORT_NAMES[electorateId] ?? electorate.name} CLOSED`;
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
    // Look comes from .piece-selection-glow in styles.css.
    glow.style.display = this.selectableSpaces.has(regionId) ? '' : 'none';
    return glow;
  }

  private createAristocratPiece(noble: Aristocrat, x: number, y: number, isElector: boolean, regionId: string): SVGElement {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', `piece aristocrat player-${noble.player} ${noble.side} ${isElector ? 'elector' : ''}`);
    g.setAttribute('filter', 'url(#piece-shadow)');
    g.style.pointerEvents = 'none';

    const playerColor = this.currentState?.players[noble.player]?.color || 'red';
    const colorHex = PLAYER_HEX[playerColor];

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

    // The age badge and tower count identify the noble type.
    const ageText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    ageText.setAttribute('x', `${x}`);
    ageText.setAttribute('y', `${y + 15}`);
    ageText.setAttribute('text-anchor', 'middle');
    ageText.setAttribute('font-weight', 'bold');
    ageText.setAttribute('font-size', '17');
    ageText.setAttribute('font-family', 'sans-serif');
    ageText.setAttribute('fill', '#ffffff');
    ageText.textContent = `${noble.age}`;
    g.appendChild(ageText);

    g.appendChild(this.createTowerIcon(noble.side, x, y - 19, 16));

    return g;
  }

  private createEmperorPiece(noble: Aristocrat, x: number, y: number, regionId: string): SVGElement {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', 'piece emperor-throne');
    g.setAttribute('filter', 'url(#piece-shadow)');
    g.style.pointerEvents = 'none';

    const playerColor = this.currentState?.players[noble.player]?.color || 'red';
    const colorHex = PLAYER_HEX[playerColor];

    g.appendChild(this.createSelectionGlow(regionId, x, y, 37.5));

    // Emperor token keeps the same square silhouette as other aristocrats.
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

    // Keep the tower icon above the age label on the Emperor's token.
    g.appendChild(this.createTowerIcon(noble.side, x, y - 22, 18));

    // Age text
    const ageText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    ageText.setAttribute('x', `${x}`);
    ageText.setAttribute('y', `${y + 17}`);
    ageText.setAttribute('text-anchor', 'middle');
    ageText.setAttribute('font-weight', 'bold');
    ageText.setAttribute('font-size', '18');
    ageText.setAttribute('font-family', 'sans-serif');
    ageText.setAttribute('fill', '#ffffff');
    ageText.textContent = `${noble.age}`;
    g.appendChild(ageText);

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
    g.setAttribute('filter', 'url(#piece-shadow)');
    g.style.pointerEvents = 'none';

    const playerColor = this.currentState?.players[knight.player]?.color || 'red';
    const colorHex = PLAYER_HEX[playerColor];

    if (regionId) {
      g.appendChild(this.createSelectionGlow(regionId, x, y, 24));
    }

    if (inCastle) {
      // Castle wall crenelations backdrop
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

    return g;
  }

  private createCityPiece(city: City, x: number, y: number, regionId = ''): SVGElement {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', `piece city ${city.player === 'empire' ? 'empire-city' : `player-${city.player}`}`);
    g.setAttribute('filter', 'url(#piece-shadow)');
    g.style.pointerEvents = 'none';

    const isEmpire = city.player === 'empire';
    const playerColor = !isEmpire ? this.currentState?.players[city.player as number]?.color || 'red' : null;
    const emperorColor = this.currentState?.players[this.currentState.emperorPlayer]?.color || 'red';
    const colorHex = isEmpire ? '#f8fafc' : PLAYER_HEX[playerColor!];
    const strokeHex = isEmpire ? PLAYER_HEX[emperorColor] : '#ffffff';

    if (regionId) {
      g.appendChild(this.createSelectionGlow(regionId, x, y, 28));
    }

    // City tile: 42×28 rectangle centered on (x, y)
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

    return g;
  }

  // ==========================================
  // Tooltip Handling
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
    const bounds = this.container.getBoundingClientRect();
    const x = event.clientX - bounds.left + 15;
    const y = event.clientY - bounds.top + 15;
    this.tooltipEl.style.left = `${x}px`;
    this.tooltipEl.style.top = `${y}px`;
  }

  private hideTooltip(): void {
    this.tooltipEl.style.display = 'none';
  }

  private getPhaseDescription(phase: GameData['phase'], isCurrent: boolean): string {
    const { title, icon } = PHASE_TITLES[phase];
    const items = (PHASE_SUMMARIES[phase] ?? []).map((line) => `<li>${line}</li>`).join('');
    const current = isCurrent ? `<div class="tooltip-prompt">▶ Current phase</div>` : '';
    return `
      <div class="tooltip-title">${icon} ${title}</div>
      <ul class="tooltip-desc tooltip-list">${items}</ul>
      ${current}
    `;
  }

  private getSpaceDescription(region: RegionData): string {
    const isSelectable = this.selectableSpaces.has(region.id);
    const selectPrompt = isSelectable ? `<div class="tooltip-prompt">👉 Click to select this space</div>` : '';

    if (region.type === 'emperor action') {
      const round = Number(region.id.match(/^round-(\d+)$/)?.[1]);
      const rewards: Record<number, string> = {
        1: '2 victory points + place 1 Empire City',
        2: '2 victory points + place 1 Empire City',
        3: '2 victory points + 1 thaler + move 1 Empire City',
        4: '1 victory point + 2 thalers',
        5: '1 victory point'
      };
      return `
        <div class="tooltip-title">👑 ${region.name}</div>
        <div class="tooltip-desc">${rewards[round] ?? 'Emperor Action'}</div>
        ${selectPrompt}
      `;
    }

    if (region.id === 'throne') {
      const noble = this.currentState?.emperorNoble;
      const empPlayer = noble ? this.currentState?.players[noble.player] : null;
      return `
        <div class="tooltip-title">👑 The Imperial Throne</div>
        <div class="tooltip-desc">
          ${noble && empPlayer ? `Occupied by Emperor ${noble.side === 'couple' ? 'Couple' : 'Baron'} (Player ${empPlayer.id + 1} - ${empPlayer.color}, Age: ${noble.age})` : 'Vacant throne'}
        </div>
        ${selectPrompt}
      `;
    }

    const parts = region.id.split('-');
    const eId = parts[0] as ElectorateId;
    const electorate = this.currentState?.electorates[eId];
    const eName = ELECTORATE_SHORT_NAMES[eId] || eId;

    if (region.id.includes('privilege')) {
      const used = electorate?.privilegeUsed;
      const description = PRIVILEGE_DESCRIPTIONS[eId];
      return `
        <div class="tooltip-title">📜 ${region.name}</div>
        <div class="tooltip-desc">${used ? 'Used this round' : 'Available'}</div>
        ${description ? `<div class="tooltip-desc">${description}</div>` : ''}
        ${selectPrompt}
      `;
    }

    if (region.id.includes('elector')) {
      const elector = electorate?.elector;
      const pColor = elector ? this.currentState?.players[elector.player]?.color : null;
      return `
        <div class="tooltip-title">👑 ${region.name}</div>
        <div class="tooltip-desc">
          ${elector ? `Elector: Player ${elector.player + 1} (${pColor}), ${elector.side}, Age ${elector.age}` : 'Empty elector seat'}
        </div>
        ${selectPrompt}
      `;
    }

    if (region.id.includes('aristocrat')) {
      const idx = parseInt(parts[2], 10) - 1;
      const piece = electorate?.aristocratSpaces[idx];
      let occupantStr = 'Empty space';
      if (piece) {
        if ('side' in piece) {
          const p = this.currentState?.players[piece.player];
          occupantStr = `Noble: Player ${piece.player + 1} (${p?.color}), ${piece.side}, Age ${piece.age}`;
        } else {
          const p = this.currentState?.players[piece.player];
          occupantStr = `Knight: Player ${piece.player + 1} (${p?.color})`;
        }
      }
      return `
        <div class="tooltip-title">🏰 ${region.name}</div>
        <div class="tooltip-desc">${occupantStr}</div>
        ${selectPrompt}
      `;
    }

    if (region.id.includes('city')) {
      const idx = parseInt(parts[2], 10) - 1;
      const city = electorate?.citySpaces[idx];
      let occupantStr = 'Empty city space';
      if (city) {
        if (city.player === 'empire') occupantStr = '🏛️ Imperial City';
        else {
          const p = this.currentState?.players[city.player as number];
          occupantStr = `🏰 City of Player ${Number(city.player) + 1} (${p?.color})`;
        }
      }
      return `
        <div class="tooltip-title">🏙️ ${region.name}</div>
        <div class="tooltip-desc">${occupantStr}</div>
        ${selectPrompt}
      `;
    }

    if (region.id.includes('castle')) {
      const idx = parseInt(parts[2], 10) - 1;
      const knight = electorate?.castleSpaces[idx];
      const p = knight ? this.currentState?.players[knight.player] : null;
      return `
        <div class="tooltip-title">🛡️ ${region.name}</div>
        <div class="tooltip-desc">
          ${knight ? `Castle garrisoned by Knight of Player ${knight.player + 1} (${p?.color})` : 'Empty castle'}
        </div>
        ${selectPrompt}
      `;
    }

    return `<div class="tooltip-title">${region.name}</div>${selectPrompt}`;
  }
}
