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
  analysis: boolean;
  replayActive: boolean;
  replayIndex: number;
  replayEnd: number;
  tutorialReadOnly?: boolean;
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
