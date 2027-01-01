# AGENTS.md

Concise guide for **In the Shadow of the Emperor** (`boardgamers/in-the-shadow-of-the-emperor`).

## BGS status & layout

- **BGS game slug:** `in-the-shadow-of-the-emperor`, version **1**, currently **private** (`public: false`). Preserve live visibility and unrelated metadata on updates.
- `engine/` — ESM TypeScript engine (`@boardgamers/in-the-shadow-of-the-emperor-engine`, entry `dist/index.js`, zero runtime deps). Exports required BGS hooks plus `moveAI`, `setPlayerMetaData`, `playerColors`, `round`, `cancelled`, `stripSecret`, `replay`, `canUndoMove`, `isLiveUpdate`, `timeIncrements`, `canLaunchAnalysisMode`, `createAnalysis`, `createAnalysisScenario`, `achievementDefinitions`, `achievements`.
- `viewer/` — Vite IIFE viewer (`window.inTheShadowOfTheEmperor`, `dist/viewer.iife.js`, `dist/viewer.css`, `dist/board.webp`, `dist/scream.ogg`, `dist/locales/*.json`). English lives in `viewer/src/locales/en.ts`; the 19 other BGS locales live in `viewer/public/locales/<lang>.json`.
- `docs/admin/` — Pictogram (`pictogram.svg`) and localized CMS rules (`rules.md`, `rules/<lang>.md`).

## Commands

```bash
# Engine
cd engine && npm run typecheck && npm run build && npm test

# Viewer
cd viewer && npm run typecheck && npm run build
```

## Invariants

- **Determinism:** Never use `Math.random()` or `Date.now()` in `engine/src/` (including `bot.ts`). Use seeded PRNGs and `logTime()`.
- **Hidden information:** During `phase_6_elect_emperor`, keep unrevealed votes out of `stripSecret`, `logSlice`, `history`, and `createAnalysisScenario`.
- **Replay & drops:** `logLength(data)` equals `data.history.length`, aligned with `replay(data, { to })`. Early drops (`manual_setup`, round 1, or <2 remaining players) set `cancelled` and `ended`.
- **Achievements:** Definitions and conditions live in `engine/src/achievements.ts`; phases record progress in `data.feats`. Increment the manifest `revision` on any definition change and never reuse an id for a different challenge.
- **I18n & appearance:** Keep all 20 BGS locale catalogs in sync with `viewer/src/locales/en.ts` (including RTL for `fa`). Honor `preferences.bgs` colors/badges/symbols, `colorBlind`, light/dark theme, `platformChat` (hidden in `analysis`), and mobile layouts without scroll traps.
- **Board art note:** `viewer/public/board.webp` (`pic153824.webp`) is a publisher board scan; replace with original artwork before making the game public if required.

## Publishing to BGS

Authenticate with a BGS admin token (`~/.bgs`, never print or commit it).

1. Bump package version(s), run checks above, and commit/push to `main`.
2. Engine: `cd engine && npm pack --pack-destination ../release` → `POST https://admin.boardgamers.space/api/admin/gameinfo/in-the-shadow-of-the-emperor/1/engine` (`Content-Type: application/octet-stream`).
3. Viewer: from `../boardgamers-mono`, run `node scripts/publish-viewer.mjs --game in-the-shadow-of-the-emperor --version 1 --dir ../in-the-shadow-of-the-emperor/viewer/dist --entry viewer.iife.js --style viewer.css --token ~/.bgs --record /tmp/itsote-release.json --apply --activate`.
4. Verify hosted artifacts and asynchronous engine installation (~1 min).

**Chat unread badge:** the platform sends `chat:state` only when the selected viewer metadata has `chat: true`. On the first release containing the badge, enable this capability after activating the supporting bundle (GET the current version, then PUT only `{ viewer: { ...current.viewer, chat: true } }` to the version endpoint). Preserve all existing viewer fields, dependencies, game visibility and engine metadata; read back to verify. The publisher preserves this flag on subsequent releases. The viewer's badge-only `ChatController` must remain closed (`setOpen(false)`); the platform dialog alone marks messages read.
