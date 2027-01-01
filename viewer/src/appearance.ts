import type { PlayerAppearance, PlayerBadge } from '@boardgamers/protocol';
import { playerBadges } from '@boardgamers/protocol/player-badges';
import {
  isPlayerSymbol,
  PLAYER_SYMBOL_IDS,
  PLAYER_SYMBOLS,
  playerSymbolGlyph,
  playerSymbolSvg,
  type PlayerSymbol
} from '@boardgamers/protocol/player-symbols';
import { PLAYER_BG_TINT, PLAYER_HEX } from './constants.js';
import type { GameData } from './types.js';

export interface ViewerRenderContext {
  activeSeat?: number;
  colorBlind: boolean;
  avatars: string[];
  bgs?: PlayerAppearance;
  platformChat: boolean;
  chatUnreadCount?: number;
  analysis: boolean;
  replayActive: boolean;
  replayIndex: number;
  replayEnd: number;
  tutorialReadOnly?: boolean;
  undoAvailable?: boolean;
  undoSecondsLeft?: number | null;
  undoPending?: boolean;
  recapAvailable?: boolean;
  recapActive?: boolean;
  recapUnreadCount?: number;
}

const HEX_COLOR_RE = /^#[a-fA-F0-9]{6}$/;
const BGS_FALLBACK_PALETTE = [
  '#da4a47',
  '#4595d1',
  '#e8c844',
  '#42a06a',
  '#e68b32',
  '#9868c5',
  '#da73aa',
  '#e8e7de',
  '#414955'
];

function squaredRgbDistance(a: string, b: string): number {
  let sum = 0;
  for (const offset of [1, 3, 5]) {
    const diff = parseInt(a.slice(offset, offset + 2), 16) - parseInt(b.slice(offset, offset + 2), 16);
    sum += diff * diff;
  }
  return sum;
}

/**
 * Resolves effective BGS player appearance for rendering:
 * - Uses host-resolved `bgs.playerColors` directly when present and non-empty.
 * - Otherwise, if `preferredPlayerColors` contains any Pro custom colors, layers them
 *   over the game's seat colors using BGS's 24^2 RGB distance collision rule (viewer
 *   seat prioritized first, then seat order).
 */
export function resolveEffectiveBgsAppearance(
  data: GameData | undefined,
  bgs: PlayerAppearance | undefined,
  preferredPlayerColors: readonly (string | null)[] | undefined,
  viewerSeat?: number
): PlayerAppearance | undefined {
  if (!data) return bgs;
  if (Array.isArray(bgs?.playerColors) && bgs.playerColors.length > 0) {
    return bgs;
  }
  if (!Array.isArray(preferredPlayerColors) || !preferredPlayerColors.some((c) => typeof c === 'string' && HEX_COLOR_RE.test(c))) {
    return bgs;
  }

  const seatCount = data.players.length;
  const defaults = data.players.map((p) => PLAYER_HEX[p.color] ?? '#94a3b8');
  const chosen: (string | undefined)[] = Array.from({ length: seatCount }, () => undefined);
  const distinct = (hex: string) =>
    chosen.every((other) => !other || squaredRgbDistance(hex, other) >= 24 * 24);

  const order: number[] = [];
  if (viewerSeat !== undefined && Number.isInteger(viewerSeat) && viewerSeat >= 0 && viewerSeat < seatCount) {
    order.push(viewerSeat);
  }
  for (let i = 0; i < seatCount; i++) {
    if (!order.includes(i)) order.push(i);
  }

  // Pass 1: apply custom Pro preferences in priority order if distinct
  for (const seat of order) {
    const pref = preferredPlayerColors[seat];
    if (typeof pref === 'string' && HEX_COLOR_RE.test(pref)) {
      const normalized = pref.toLowerCase();
      if (distinct(normalized)) {
        chosen[seat] = normalized;
      }
    }
  }

  // Pass 2: keep unaffected seats' shuffled game defaults if distinct
  for (const seat of order) {
    if (chosen[seat]) continue;
    const def = defaults[seat].toLowerCase();
    if (HEX_COLOR_RE.test(def) && distinct(def)) {
      chosen[seat] = def;
    }
  }

  // Pass 3: fill any remaining colliding seats from defaults + BGS fallback palette
  const candidates = [...defaults.map((c) => c.toLowerCase()), ...BGS_FALLBACK_PALETTE];
  for (const seat of order) {
    if (chosen[seat]) continue;
    const pick = candidates.find((c) => HEX_COLOR_RE.test(c) && distinct(c));
    if (pick) {
      chosen[seat] = pick;
    } else {
      // Maximize minimum distance if all collide
      let best = '#808080';
      let bestMin = -1;
      for (const c of candidates) {
        if (!HEX_COLOR_RE.test(c)) continue;
        const minDist = chosen.reduce(
          (acc, other) => (other ? Math.min(acc, squaredRgbDistance(c, other)) : acc),
          Infinity
        );
        if (minDist > bestMin) {
          bestMin = minDist;
          best = c;
        }
      }
      chosen[seat] = best;
    }
  }

  return {
    ...(bgs ?? {}),
    players: bgs?.players ?? [],
    playerColors: chosen.map((c, i) => c ?? defaults[i])
  };
}

export function getPlayerHex(data: GameData | undefined, seat: number, bgs?: PlayerAppearance): string {
  const customColors = bgs?.playerColors;
  if (Array.isArray(customColors) && customColors.length > 0) {
    const custom = customColors[seat];
    if (typeof custom === 'string' && custom.trim().length > 0) {
      return custom.trim();
    }
  }
  const color = data?.players[seat]?.color;
  return color ? PLAYER_HEX[color] : '#94a3b8';
}

export function hexToRgba(color: string, alpha: number): string {
  const trimmed = color.trim();
  const shortMatch = trimmed.match(/^#([0-9a-fA-F]{3})$/);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split('').map((ch) => parseInt(ch + ch, 16));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const fullMatch = trimmed.match(/^#([0-9a-fA-F]{6})$/);
  if (fullMatch) {
    const hex = fullMatch[1];
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `color-mix(in srgb, ${trimmed} ${Math.round(alpha * 100)}%, transparent)`;
}

export function getPlayerTint(data: GameData | undefined, seat: number, bgs?: PlayerAppearance): string {
  const customColors = bgs?.playerColors;
  if (Array.isArray(customColors) && customColors.length > 0 && customColors[seat]?.trim()) {
    return hexToRgba(customColors[seat], 0.15);
  }
  const color = data?.players[seat]?.color;
  return color ? PLAYER_BG_TINT[color] : 'rgba(148, 163, 184, 0.15)';
}

export function getPlayerSymbolId(seat: number, bgs?: PlayerAppearance): PlayerSymbol {
  const hostSymbol = bgs?.playerSymbols?.[seat];
  if (isPlayerSymbol(hostSymbol)) {
    return hostSymbol;
  }
  const safeIndex = Math.abs(seat) % PLAYER_SYMBOL_IDS.length;
  return PLAYER_SYMBOL_IDS[safeIndex];
}

export function getPlayerSymbolGlyph(seat: number, bgs?: PlayerAppearance): string {
  return playerSymbolGlyph(getPlayerSymbolId(seat, bgs), '●');
}

export function getPlayerSymbolSvg(seat: number, bgs?: PlayerAppearance): string {
  return playerSymbolSvg(getPlayerSymbolId(seat, bgs));
}

export function getPlayerSymbolPath(seat: number, bgs?: PlayerAppearance): string {
  return PLAYER_SYMBOLS[getPlayerSymbolId(seat, bgs)].path;
}

export function getSeatBadges(seat: number, bgs?: PlayerAppearance): PlayerBadge[] {
  return playerBadges(bgs, seat);
}

export function getContrastTextColor(color: string): '#0f172a' | '#ffffff' {
  const trimmed = color.trim();
  const fullMatch = trimmed.match(/^#([0-9a-fA-F]{6})$/);
  if (!fullMatch) return '#ffffff';
  const hex = fullMatch[1];
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.62 ? '#0f172a' : '#ffffff';
}

export function renderPlayerSymbolHtml(
  seat: number,
  colorHex: string,
  colorBlind: boolean,
  bgs?: PlayerAppearance
): string {
  if (!colorBlind) return '';
  const svg = getPlayerSymbolSvg(seat, bgs);
  const symbolId = getPlayerSymbolId(seat, bgs);
  return `<span class="player-symbol-badge" style="color: ${colorHex};" data-symbol="${symbolId}" aria-hidden="true">${svg}</span>`;
}
