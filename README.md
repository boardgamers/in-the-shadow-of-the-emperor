# In the Shadow of the Emperor

Digital adaptation of Ralf Burkert's 2004 board game *In the Shadow of the Emperor* (*Im Schatten des Kaisers*) for [Boardgamers.space](https://boardgamers.space/boardgame/in-the-shadow-of-the-emperor), supporting 2–4 players, bot seats, deterministic replays, analysis mode, light/dark themes, color-blind markers, and all 20 BGS interface languages.

![In the Shadow of the Emperor gameplay screenshot](docs/screenshot.png)

> Unofficial open-source implementation. *In the Shadow of the Emperor* was designed by Ralf Burkert, illustrated by Christof Tisch, and published by Hans im Glück and Rio Grande Games. Not affiliated with or endorsed by the designer or publishers.

## Repository layout

- `engine/` — Deterministic TypeScript rules engine (`@boardgamers/in-the-shadow-of-the-emperor-engine`), bot AI (`moveAI`), replay, and analysis hooks.
- `viewer/` — Interactive browser viewer built with Vite (`@boardgamers/protocol/viewer`), light/dark themes, color-blind symbols, and 20 locale catalogs (`viewer/public/locales/`).
- `docs/admin/` — BGS pictogram (`pictogram.svg`) and localized player rules (`rules.md`, `rules/<lang>.md`).
- `tools/board-mapper/` — Offline HTML tool for editing board region polygons and slot coordinates.
- [AGENTS.md](AGENTS.md) — Concise development and BGS publishing notes.

## Development

Requires Node.js ≥ 24 and npm.

```bash
# Engine checks and tests
cd engine
npm install
npm run typecheck
npm run build
npm test

# Viewer dev server (local playtest harness with hot-seat & bots)
cd ../viewer
npm install
npm run dev
```

Build the BGS viewer bundle (`viewer/dist/`):

```bash
cd viewer
npm run typecheck
npm run build
```

## License

MIT — see [LICENSE](LICENSE).
