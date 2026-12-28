# Board Game Region & Coordinate Mapper

An interactive visual tool to map regions, piece placement slots, and graph adjacencies for **Boardgamers.space** (BGS) game engines and viewers.

---

## 🚀 How to Run

You do not need to install anything or run a server.

Simply double-click:
`tools/board-mapper/index.html`

Or open it directly in Google Chrome, Edge, Firefox, or Safari:
`file:///c:/Users/Fabio/Documents/Antigravity/In%20the%20Shadow%20of%20the%20Emperor/tools/board-mapper/index.html`

---

## 🛠 Features

1. **Board Image Support**:
   - Drag and drop your board image (PNG, JPG, WebP, SVG) directly into the window or click **"Load Image"**.
   - If you don't have your image handy yet, click **"Load Sample Board Canvas"** to explore the tool immediately.

2. **Pan & Zoom**:
   - **Zoom**: Mouse wheel or `+` / `−` buttons.
   - **Pan**: Hold <kbd>Spacebar</kbd> and drag, or middle-mouse drag, or drag on empty canvas.
   - **Fit**: Press <kbd>F</kbd> or click "Fit" to center the whole board.

3. **Drawing Regions [P]**:
   - Press <kbd>P</kbd> to activate the polygon tool.
   - Click around the perimeter of any territory or region to place boundary vertices.
   - Close the polygon by clicking near your starting point or pressing <kbd>Enter</kbd>.

4. **Editing Boundaries [V]**:
   - Press <kbd>V</kbd> to select any region.
   - Drag any white vertex circle to adjust corners and curves.
   - Double-click a vertex to delete it.

5. **Piece Placement Slots [S]**:
   - Press <kbd>S</kbd> and click inside a region to create piece slots (e.g., knight spots, cities, elector cards).
   - In Select mode <kbd>V</kbd>, drag slots to fine-tune their location.

6. **Neighbor Adjacency Linking [L]**:
   - Press <kbd>L</kbd> to enter Link mode.
   - Click **Region A**, then click **Region B** to create an adjacency connection between them.
   - Click them again to remove the connection.

7. **Auto-Save & Export**:
   - **Auto-save**: Every edit is automatically saved in your browser's local storage.
   - **Export JSON**: Generates a clean `board-regions.json` containing the region boundaries, piece slot coordinates, centroids, and adjacency graphs formatted for the Boardgamers.space TypeScript game engine.
   - **Export SVG**: Generates an interactive SVG overlay ready to be imported into the frontend viewer.
