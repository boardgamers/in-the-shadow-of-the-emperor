/**
 * Board Game Space & Coordinate Mapper
 * Customized for In the Shadow of the Emperor (Boardgamers.space)
 */

class BoardMapper {
  constructor() {
    // Canvas & View State
    this.board = {
      name: '',
      width: 0,
      height: 0,
      dataUrl: null
    };

    this.view = {
      panX: 40,
      panY: 40,
      zoom: 1.0,
      minZoom: 0.1,
      maxZoom: 5.0
    };

    // Game Elements Data Model
    this.regions = [];
    this.selectedRegionId = null;
    this.selectedVertexIndex = null;

    // Active Tool & Operation State
    this.currentTool = 'select'; // 'select' | 'box' | 'polygon'
    this.drawingPoints = [];
    this.boxStartPoint = null;

    // Interaction & Drag Tracking
    this.isPanning = false;
    this.isSpacePressed = false;
    this.dragStart = { x: 0, y: 0 };
    this.draggingTarget = null; // { type: 'vertex' | 'slot' | 'region', index, id }
    this.mouseCoords = { x: 0, y: 0 };

    // DOM Elements Cache
    this.initElements();
    this.initEventListeners();
    this.loadFromStorage();
    this.updateUI();
  }

  initElements() {
    this.viewport = document.getElementById('viewport');
    this.svg = document.getElementById('board-svg');
    this.boardImg = document.getElementById('board-image');
    this.boardInfo = document.getElementById('board-info');
    this.cursorCoords = document.getElementById('cursor-coords');
    this.modeInstruction = document.getElementById('mode-instruction');
    this.emptyState = document.getElementById('empty-state');
    this.zoomLevel = document.getElementById('zoom-level');

    // Layers
    this.layerRegions = document.getElementById('layer-regions');
    this.layerDrawing = document.getElementById('layer-drawing');
    this.layerSlots = document.getElementById('layer-slots');
    this.layerVertices = document.getElementById('layer-vertices');

    // Panels & Inputs
    this.inspectorBody = document.getElementById('inspector-body');
    this.inspectorStatus = document.getElementById('inspector-status');
    this.regionsList = document.getElementById('regions-list');
    this.regionCount = document.getElementById('region-count');
    this.regionSearch = document.getElementById('region-search');
  }

  initEventListeners() {
    // Tool buttons
    document.getElementById('tool-select').addEventListener('click', () => this.setTool('select'));
    document.getElementById('tool-box').addEventListener('click', () => this.setTool('box'));
    document.getElementById('tool-polygon').addEventListener('click', () => this.setTool('polygon'));

    // Zoom controls
    document.getElementById('btn-zoom-in').addEventListener('click', () => this.adjustZoom(1.2));
    document.getElementById('btn-zoom-out').addEventListener('click', () => this.adjustZoom(1 / 1.2));
    document.getElementById('btn-zoom-reset').addEventListener('click', () => this.resetZoom());
    document.getElementById('btn-zoom-fit').addEventListener('click', () => this.fitToScreen());

    // File loading
    const handleImageFile = (file) => {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => this.loadBoardImage(e.target.result, file.name);
      reader.readAsDataURL(file);
    };

    document.getElementById('image-loader').addEventListener('change', (e) => handleImageFile(e.target.files[0]));
    document.getElementById('empty-image-loader').addEventListener('change', (e) => handleImageFile(e.target.files[0]));
    document.getElementById('btn-demo-board').addEventListener('click', () => this.createDemoBoard());

    // Drag and drop image
    this.viewport.addEventListener('dragover', (e) => e.preventDefault());
    this.viewport.addEventListener('drop', (e) => {
      e.preventDefault();
      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleImageFile(e.dataTransfer.files[0]);
      }
    });

    // Import / Export
    document.getElementById('btn-export-json').addEventListener('click', () => this.exportJSON());
    document.getElementById('btn-export-svg').addEventListener('click', () => this.exportSVG());
    document.getElementById('btn-import-json').addEventListener('click', () => document.getElementById('json-importer').click());
    document.getElementById('json-importer').addEventListener('change', (e) => this.importJSON(e.target.files[0]));

    // Viewport mouse interactions
    this.viewport.addEventListener('mousedown', (e) => this.handleMouseDown(e));
    window.addEventListener('mousemove', (e) => this.handleMouseMove(e));
    window.addEventListener('mouseup', (e) => this.handleMouseUp(e));
    this.viewport.addEventListener('wheel', (e) => this.handleWheel(e), { passive: false });
    this.viewport.addEventListener('dblclick', (e) => this.handleDoubleClick(e));

    // Keyboard Shortcuts
    window.addEventListener('keydown', (e) => this.handleKeyDown(e));
    window.addEventListener('keyup', (e) => this.handleKeyUp(e));

    // Collapsible sidebars
    document.querySelectorAll('.toggleable').forEach(header => {
      header.addEventListener('click', () => {
        header.parentElement.classList.toggle('collapsed');
      });
    });

    // Filter search
    this.regionSearch.addEventListener('input', (e) => this.renderRegionsList(e.target.value));
  }

  // ==========================================
  // Image Loading & Coordinate Math
  // ==========================================

  loadBoardImage(dataUrl, name) {
    const img = new Image();
    img.onload = () => {
      this.board = {
        name: name || 'pic153824.webp',
        width: img.naturalWidth,
        height: img.naturalHeight,
        dataUrl: dataUrl
      };

      this.boardImg.setAttribute('href', dataUrl);
      this.boardImg.setAttribute('width', this.board.width);
      this.boardImg.setAttribute('height', this.board.height);

      this.svg.setAttribute('viewBox', `0 0 ${this.board.width} ${this.board.height}`);
      this.svg.setAttribute('width', this.board.width);
      this.svg.setAttribute('height', this.board.height);

      this.emptyState.style.display = 'none';
      this.boardInfo.textContent = `${this.board.name} (${this.board.width}×${this.board.height}px)`;

      this.fitToScreen();
      this.saveToStorage();
      this.render();
    };
    img.src = dataUrl;
  }

  createDemoBoard() {
    this.loadBoardImage('pic153824.webp', 'pic153824.webp');
  }

  screenToSvg(clientX, clientY) {
    const rect = this.viewport.getBoundingClientRect();
    const viewportX = clientX - rect.left;
    const viewportY = clientY - rect.top;

    const x = Math.round((viewportX - this.view.panX) / this.view.zoom);
    const y = Math.round((viewportY - this.view.panY) / this.view.zoom);

    return { x, y };
  }

  // ==========================================
  // Pan & Zoom
  // ==========================================

  updateTransform() {
    this.svg.style.transform = `translate(${this.view.panX}px, ${this.view.panY}px) scale(${this.view.zoom})`;
    this.zoomLevel.textContent = `${Math.round(this.view.zoom * 100)}%`;
  }

  adjustZoom(factor, centerClientX = null, centerClientY = null) {
    const prevZoom = this.view.zoom;
    let nextZoom = Math.max(this.view.minZoom, Math.min(this.view.maxZoom, prevZoom * factor));

    if (centerClientX !== null && centerClientY !== null) {
      const rect = this.viewport.getBoundingClientRect();
      const mouseX = centerClientX - rect.left;
      const mouseY = centerClientY - rect.top;

      this.view.panX = mouseX - (mouseX - this.view.panX) * (nextZoom / prevZoom);
      this.view.panY = mouseY - (mouseY - this.view.panY) * (nextZoom / prevZoom);
    } else {
      const vpWidth = this.viewport.clientWidth;
      const vpHeight = this.viewport.clientHeight;
      this.view.panX = vpWidth / 2 - (vpWidth / 2 - this.view.panX) * (nextZoom / prevZoom);
      this.view.panY = vpHeight / 2 - (vpHeight / 2 - this.view.panY) * (nextZoom / prevZoom);
    }

    this.view.zoom = nextZoom;
    this.updateTransform();
  }

  resetZoom() {
    this.view.zoom = 1.0;
    this.view.panX = 40;
    this.view.panY = 40;
    this.updateTransform();
  }

  fitToScreen() {
    if (!this.board.width || !this.board.height) return;
    const padding = 40;
    const vpW = this.viewport.clientWidth - padding * 2;
    const vpH = this.viewport.clientHeight - padding * 2;

    const scaleX = vpW / this.board.width;
    const scaleY = vpH / this.board.height;
    this.view.zoom = Math.min(scaleX, scaleY);

    this.view.panX = (this.viewport.clientWidth - this.board.width * this.view.zoom) / 2;
    this.view.panY = (this.viewport.clientHeight - this.board.height * this.view.zoom) / 2;
    this.updateTransform();
  }

  // ==========================================
  // Tool Modes & User Input
  // ==========================================

  setTool(tool) {
    if (this.currentTool === 'polygon' && this.drawingPoints.length > 0) {
      if (!confirm('Discard active polygon drawing?')) return;
      this.drawingPoints = [];
      this.renderDrawingPreview();
    }
    this.boxStartPoint = null;

    this.currentTool = tool;

    document.querySelectorAll('.tool-btn').forEach(btn => btn.classList.remove('active'));
    const activeBtn = document.getElementById(`tool-${tool}`);
    if (activeBtn) activeBtn.classList.add('active');

    this.viewport.className = `mode-${tool}`;

    const instructions = {
      select: 'Select & Move: Click a space to inspect. Drag corners to adjust size, or drag the space to move it.',
      box: 'Draw Box: Click & drag (or click opposite corners) to quickly create a rectangular space.',
      polygon: 'Draw Polygon: Click around the perimeter. Press Enter or click first point to close.'
    };
    this.modeInstruction.textContent = instructions[tool] || '';
    this.render();
  }

  handleMouseDown(e) {
    if (e.target.closest('#status-bar') || e.target.closest('#empty-state')) return;

    // Pan with spacebar or middle click or alt-click
    if (this.isSpacePressed || e.button === 1 || (e.button === 0 && e.altKey)) {
      this.isPanning = true;
      this.dragStart = { x: e.clientX - this.view.panX, y: e.clientY - this.view.panY };
      e.preventDefault();
      return;
    }

    if (!this.board.width) return;
    const coords = this.screenToSvg(e.clientX, e.clientY);

    // 1. Tool: Quick Box Drawing [B]
    if (this.currentTool === 'box') {
      if (!this.boxStartPoint) {
        this.boxStartPoint = coords;
      } else {
        // Complete box
        this.finishBox(this.boxStartPoint, coords);
        this.boxStartPoint = null;
      }
      return;
    }

    // 2. Tool: Polygon Drawing [P]
    if (this.currentTool === 'polygon') {
      if (e.button === 0) {
        if (this.drawingPoints.length >= 3) {
          const first = this.drawingPoints[0];
          const dist = Math.hypot(coords.x - first.x, coords.y - first.y);
          if (dist < 18 / this.view.zoom) {
            this.finishPolygon();
            return;
          }
        }
        this.drawingPoints.push(coords);
        this.renderDrawingPreview();
      }
      return;
    }

    // 3. Tool: Select Mode [V]
    if (this.currentTool === 'select') {
      const selectedRegion = this.getSelectedRegion();
      if (selectedRegion) {
        // Check if clicking a vertex
        const vertexIndex = this.findVertexNear(selectedRegion, coords, 12 / this.view.zoom);
        if (vertexIndex !== -1) {
          this.draggingTarget = { type: 'vertex', regionId: selectedRegion.id, index: vertexIndex };
          this.selectedVertexIndex = vertexIndex;
          return;
        }

        // Check if clicking the piece slot
        if (selectedRegion.slots && selectedRegion.slots[0]) {
          const slot = selectedRegion.slots[0];
          if (Math.hypot(slot.x - coords.x, slot.y - coords.y) <= 14 / this.view.zoom) {
            this.draggingTarget = { type: 'slot', regionId: selectedRegion.id };
            return;
          }
        }
      }

      // Check if clicking any space
      const clickedRegion = this.findRegionAtPoint(coords.x, coords.y);
      if (clickedRegion) {
        this.selectedRegionId = clickedRegion.id;
        this.selectedVertexIndex = null;
        // Allow dragging the entire region
        this.draggingTarget = {
          type: 'region',
          regionId: clickedRegion.id,
          originX: coords.x,
          originY: coords.y,
          initialPoints: clickedRegion.points.map(p => [...p]),
          initialSlot: clickedRegion.slots && clickedRegion.slots[0] ? { ...clickedRegion.slots[0] } : null
        };
      } else {
        // Clicked empty background: initiate viewport pan
        this.isPanning = true;
        this.dragStart = { x: e.clientX - this.view.panX, y: e.clientY - this.view.panY };
        this.selectedRegionId = null;
      }
      this.render();
      this.updateInspector();
    }
  }

  handleMouseMove(e) {
    if (!this.board.width) return;

    const coords = this.screenToSvg(e.clientX, e.clientY);
    this.mouseCoords = coords;
    this.cursorCoords.textContent = `X: ${coords.x}, Y: ${coords.y}`;

    // Viewport Panning
    if (this.isPanning) {
      this.view.panX = e.clientX - this.dragStart.x;
      this.view.panY = e.clientY - this.dragStart.y;
      this.updateTransform();
      return;
    }

    // Dragging
    if (this.draggingTarget) {
      const region = this.regions.find(r => r.id === this.draggingTarget.regionId);
      if (!region) return;

      if (this.draggingTarget.type === 'vertex') {
        region.points[this.draggingTarget.index] = [coords.x, coords.y];
        // Keep slot centered
        this.syncSlotCentroid(region);
        this.render();
      } else if (this.draggingTarget.type === 'slot') {
        if (region.slots && region.slots[0]) {
          region.slots[0].x = coords.x;
          region.slots[0].y = coords.y;
          this.render();
        }
      } else if (this.draggingTarget.type === 'region') {
        const dx = coords.x - this.draggingTarget.originX;
        const dy = coords.y - this.draggingTarget.originY;
        region.points = this.draggingTarget.initialPoints.map(([x, y]) => [x + dx, y + dy]);
        if (this.draggingTarget.initialSlot && region.slots && region.slots[0]) {
          region.slots[0].x = this.draggingTarget.initialSlot.x + dx;
          region.slots[0].y = this.draggingTarget.initialSlot.y + dy;
        }
        this.render();
      }
      return;
    }

    // Box drawing rubberband preview
    if (this.currentTool === 'box' && this.boxStartPoint) {
      this.renderBoxPreview(this.boxStartPoint, coords);
      return;
    }

    // Polygon drawing rubberband preview
    if (this.currentTool === 'polygon' && this.drawingPoints.length > 0) {
      this.renderDrawingPreview(coords);
    }
  }

  handleMouseUp() {
    this.isPanning = false;
    if (this.draggingTarget) {
      this.draggingTarget = null;
      this.saveToStorage();
      this.updateInspector();
    }
  }

  handleWheel(e) {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    this.adjustZoom(factor, e.clientX, e.clientY);
  }

  handleDoubleClick(e) {
    const coords = this.screenToSvg(e.clientX, e.clientY);
    if (this.currentTool === 'polygon' && this.drawingPoints.length >= 3) {
      this.finishPolygon();
      return;
    }

    if (this.currentTool === 'select' && this.selectedRegionId) {
      const region = this.getSelectedRegion();
      if (!region) return;

      const vertexIdx = this.findVertexNear(region, coords, 12 / this.view.zoom);
      if (vertexIdx !== -1 && region.points.length > 3) {
        region.points.splice(vertexIdx, 1);
        this.syncSlotCentroid(region);
        this.render();
        this.saveToStorage();
      }
    }
  }

  handleKeyDown(e) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') {
      return;
    }

    if (e.key === ' ') {
      this.isSpacePressed = true;
      this.viewport.style.cursor = 'grab';
    } else if (e.key === 'v' || e.key === 'V') {
      this.setTool('select');
    } else if (e.key === 'b' || e.key === 'B') {
      this.setTool('box');
    } else if (e.key === 'p' || e.key === 'P') {
      this.setTool('polygon');
    } else if (e.key === 'f' || e.key === 'F') {
      this.fitToScreen();
    } else if (e.key === 'Enter') {
      if (this.currentTool === 'polygon' && this.drawingPoints.length >= 3) {
        this.finishPolygon();
      }
    } else if (e.key === 'Escape') {
      this.drawingPoints = [];
      this.boxStartPoint = null;
      this.layerDrawing.innerHTML = '';
      this.selectedRegionId = null;
      this.render();
      this.updateInspector();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      this.deleteSelected();
    }
  }

  handleKeyUp(e) {
    if (e.key === ' ') {
      this.isSpacePressed = false;
      this.viewport.style.cursor = '';
    }
  }

  // ==========================================
  // Shape Creation & Geometry
  // ==========================================

  finishBox(p1, p2) {
    const minX = Math.min(p1.x, p2.x);
    const maxX = Math.max(p1.x, p2.x);
    const minY = Math.min(p1.y, p2.y);
    const maxY = Math.max(p1.y, p2.y);

    if (maxX - minX < 8 || maxY - minY < 8) return; // Ignore tiny accidental clicks

    const points = [
      [minX, minY],
      [maxX, minY],
      [maxX, maxY],
      [minX, maxY]
    ];

    this.createSpace(points);
    this.layerDrawing.innerHTML = '';
    this.setTool('select');
  }

  finishPolygon() {
    if (this.drawingPoints.length < 3) return;
    const points = this.drawingPoints.map(p => [p.x, p.y]);
    this.createSpace(points);
    this.drawingPoints = [];
    this.layerDrawing.innerHTML = '';
    this.setTool('select');
  }

  createSpace(points) {
    const count = this.regions.length + 1;
    const defaultId = `space-${count}`;
    const defaultName = `Space ${count}`;

    // Color palette by role
    const defaultRole = 'aristocrat space';
    const color = this.getRoleColor(defaultRole);

    const centroid = this.getCentroid(points);

    // EXACTLY ONE SLOT per region at the centroid
    const newRegion = {
      id: defaultId,
      name: defaultName,
      type: defaultRole,
      color: color,
      points: points,
      slots: [
        {
          id: `slot-${count}`,
          x: centroid.x,
          y: centroid.y,
          label: 'Slot 1',
          type: 'general'
        }
      ],
      notes: ''
    };

    this.regions.push(newRegion);
    this.selectedRegionId = newRegion.id;
    this.saveToStorage();
    this.updateInspector();
    this.render();
  }

  getRoleColor(type) {
    const colors = {
      'elector': '#ec4899',          // Magenta / Pink
      'privilege': '#06b6d4',        // Cyan
      'city': '#10b981',             // Green
      'aristocrat space': '#f59e0b', // Amber / Gold
      'castle': '#8b5cf6'            // Purple
    };
    return colors[type] || '#3b82f6';
  }

  syncSlotCentroid(region) {
    const centroid = this.getCentroid(region.points);
    if (!region.slots || region.slots.length === 0) {
      region.slots = [{
        id: `slot-1`,
        x: centroid.x,
        y: centroid.y,
        label: 'Slot 1',
        type: 'general'
      }];
    } else {
      region.slots[0].x = centroid.x;
      region.slots[0].y = centroid.y;
    }
  }

  renderBoxPreview(p1, p2) {
    this.layerDrawing.innerHTML = '';
    const minX = Math.min(p1.x, p2.x);
    const maxX = Math.max(p1.x, p2.x);
    const minY = Math.min(p1.y, p2.y);
    const maxY = Math.max(p1.y, p2.y);

    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', minX);
    rect.setAttribute('y', minY);
    rect.setAttribute('width', maxX - minX);
    rect.setAttribute('height', maxY - minY);
    rect.setAttribute('fill', 'rgba(16, 185, 129, 0.25)');
    rect.setAttribute('stroke', '#10b981');
    rect.setAttribute('stroke-width', '2');
    rect.setAttribute('stroke-dasharray', '4 4');
    this.layerDrawing.appendChild(rect);
  }

  renderDrawingPreview(currentCoords = null) {
    this.layerDrawing.innerHTML = '';
    if (this.drawingPoints.length === 0) return;

    let pointsStr = this.drawingPoints.map(p => `${p.x},${p.y}`).join(' ');
    if (currentCoords) {
      pointsStr += ` ${currentCoords.x},${currentCoords.y}`;
    }

    const polyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    polyline.setAttribute('points', pointsStr);
    polyline.setAttribute('class', 'drawing-line');
    polyline.setAttribute('fill', 'none');
    this.layerDrawing.appendChild(polyline);

    this.drawingPoints.forEach((p, idx) => {
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', p.x);
      circle.setAttribute('cy', p.y);
      circle.setAttribute('r', idx === 0 ? 7 : 4);
      circle.setAttribute('class', 'drawing-point');
      if (idx === 0) {
        circle.setAttribute('stroke', '#f59e0b');
        circle.setAttribute('stroke-width', '3');
      }
      this.layerDrawing.appendChild(circle);
    });
  }

  findRegionAtPoint(x, y) {
    for (let i = this.regions.length - 1; i >= 0; i--) {
      const region = this.regions[i];
      if (this.isPointInPolygon(x, y, region.points)) {
        return region;
      }
    }
    return null;
  }

  isPointInPolygon(x, y, points) {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const xi = points[i][0], yi = points[i][1];
      const xj = points[j][0], yj = points[j][1];

      const intersect = ((yi > y) !== (yj > y)) &&
        (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  getCentroid(points) {
    let xSum = 0, ySum = 0;
    points.forEach(p => {
      xSum += p[0];
      ySum += p[1];
    });
    return {
      x: Math.round(xSum / points.length),
      y: Math.round(ySum / points.length)
    };
  }

  findVertexNear(region, coords, radius) {
    for (let i = 0; i < region.points.length; i++) {
      const [px, py] = region.points[i];
      if (Math.hypot(px - coords.x, py - coords.y) <= radius) {
        return i;
      }
    }
    return -1;
  }

  deleteSelected() {
    if (this.selectedRegionId) {
      const region = this.getSelectedRegion();
      if (confirm(`Delete space "${region.name}" (${region.id})?`)) {
        this.regions = this.regions.filter(r => r.id !== this.selectedRegionId);
        this.selectedRegionId = null;
        this.saveToStorage();
        this.render();
        this.updateInspector();
      }
    }
  }

  getSelectedRegion() {
    return this.regions.find(r => r.id === this.selectedRegionId) || null;
  }

  // ==========================================
  // Main Canvas Rendering
  // ==========================================

  render() {
    this.renderRegions();
    this.renderSlots();
    this.renderVertices();
    this.renderRegionsList(this.regionSearch.value);
  }

  renderRegions() {
    this.layerRegions.innerHTML = '';

    this.regions.forEach(region => {
      const isSelected = region.id === this.selectedRegionId;

      const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
      polygon.setAttribute('points', region.points.map(p => `${p[0]},${p[1]}`).join(' '));
      polygon.setAttribute('class', `region-polygon ${isSelected ? 'selected' : ''}`);
      polygon.setAttribute('data-id', region.id);

      const color = region.color || this.getRoleColor(region.type);
      if (!isSelected) {
        polygon.style.fill = `${color}40`;
        polygon.style.stroke = color;
      }

      this.layerRegions.appendChild(polygon);

      // Centroid Label
      const centroid = this.getCentroid(region.points);
      const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      text.setAttribute('x', centroid.x);
      text.setAttribute('y', centroid.y - 12);
      text.setAttribute('class', 'region-label');
      text.textContent = region.name;
      this.layerRegions.appendChild(text);
    });
  }

  renderSlots() {
    this.layerSlots.innerHTML = '';

    this.regions.forEach(region => {
      if (!region.slots || !region.slots[0]) return;
      const slot = region.slots[0];
      const isSelected = region.id === this.selectedRegionId;

      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'slot-marker');

      // Slot circle
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', slot.x);
      circle.setAttribute('cy', slot.y);
      circle.setAttribute('r', 10);
      circle.setAttribute('class', 'slot-circle');
      if (isSelected) {
        circle.setAttribute('stroke', '#38bdf8');
        circle.setAttribute('fill', 'rgba(56, 189, 248, 0.5)');
      }
      g.appendChild(circle);

      // Inner dot
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('cx', slot.x);
      dot.setAttribute('cy', slot.y);
      dot.setAttribute('r', 3);
      dot.setAttribute('class', 'slot-inner');
      g.appendChild(dot);

      this.layerSlots.appendChild(g);
    });
  }

  renderVertices() {
    this.layerVertices.innerHTML = '';
    const selectedRegion = this.getSelectedRegion();
    if (!selectedRegion || this.currentTool !== 'select') return;

    selectedRegion.points.forEach(([x, y], idx) => {
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', x);
      circle.setAttribute('cy', y);
      circle.setAttribute('r', 5);
      circle.setAttribute('class', 'vertex-point');
      circle.setAttribute('data-vertex-index', idx);
      this.layerVertices.appendChild(circle);
    });
  }

  // ==========================================
  // Sidebar Inspector & UI Sync
  // ==========================================

  updateUI() {
    this.regionCount.textContent = this.regions.length;
    this.updateInspector();
    this.render();
  }

  updateInspector() {
    const region = this.getSelectedRegion();

    if (!region) {
      this.inspectorStatus.textContent = 'None selected';
      this.inspectorBody.innerHTML = `
        <div class="empty-inspector">
          <p class="muted">Click on a space to view or edit its role and coordinates.</p>
        </div>
      `;
      return;
    }

    this.inspectorStatus.textContent = region.id;

    // The 5 official roles
    const roles = [
      { id: 'elector', label: 'Elector' },
      { id: 'privilege', label: 'Privilege' },
      { id: 'city', label: 'City' },
      { id: 'aristocrat space', label: 'Aristocrat Space' },
      { id: 'castle', label: 'Castle' }
    ];

    const roleOptions = roles.map(r => `
      <option value="${r.id}" ${region.type === r.id ? 'selected' : ''}>${r.label}</option>
    `).join('');

    const slotCoords = region.slots && region.slots[0]
      ? `(${region.slots[0].x}, ${region.slots[0].y})`
      : 'None';

    this.inspectorBody.innerHTML = `
      <div class="form-row">
        <div class="form-group" style="flex: 2;">
          <label>Display Name</label>
          <input type="text" id="prop-name" value="${region.name}" placeholder="e.g. Trier Elector" />
        </div>
        <div class="form-group" style="flex: 1;">
          <label>Color</label>
          <input type="color" id="prop-color" value="${region.color || this.getRoleColor(region.type)}" />
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label>Unique ID</label>
          <input type="text" id="prop-id" value="${region.id}" placeholder="e.g. trier-elector" />
        </div>
        <div class="form-group">
          <label>Role / Type</label>
          <select id="prop-type">
            ${roleOptions}
          </select>
        </div>
      </div>

      <div class="form-group">
        <label>Piece Slot Position</label>
        <div style="font-size: 12px; color: var(--text-muted); padding: 4px 0;">
          📍 Anchor at: <strong style="color: #60a5fa;">${slotCoords}</strong> (1 slot)
        </div>
      </div>

      <div class="form-group">
        <label>Game Notes</label>
        <textarea id="prop-notes" rows="2" placeholder="e.g. costs 2 AP">${region.notes || ''}</textarea>
      </div>

      <div class="btn-group">
        <button id="btn-delete-region" class="btn-sm danger">Delete Space</button>
      </div>
    `;

    // Event listeners
    const nameInput = document.getElementById('prop-name');
    nameInput.addEventListener('input', (e) => {
      region.name = e.target.value;
      this.render();
      this.saveToStorage();
    });

    const colorInput = document.getElementById('prop-color');
    colorInput.addEventListener('input', (e) => {
      region.color = e.target.value;
      this.render();
      this.saveToStorage();
    });

    const idInput = document.getElementById('prop-id');
    idInput.addEventListener('change', (e) => {
      const newId = e.target.value.trim().toLowerCase().replace(/\s+/g, '-');
      if (newId && newId !== region.id) {
        region.id = newId;
        this.selectedRegionId = newId;
        this.updateInspector();
        this.render();
        this.saveToStorage();
      }
    });

    const typeSelect = document.getElementById('prop-type');
    typeSelect.addEventListener('change', (e) => {
      region.type = e.target.value;
      region.color = this.getRoleColor(region.type);
      this.updateInspector();
      this.render();
      this.saveToStorage();
    });

    const notesText = document.getElementById('prop-notes');
    notesText.addEventListener('input', (e) => {
      region.notes = e.target.value;
      this.saveToStorage();
    });

    document.getElementById('btn-delete-region').addEventListener('click', () => this.deleteSelected());
  }

  renderRegionsList(filter = '') {
    this.regionsList.innerHTML = '';
    const term = (filter || '').toLowerCase();

    const filtered = this.regions.filter(r =>
      r.name.toLowerCase().includes(term) || r.id.toLowerCase().includes(term) || (r.type || '').toLowerCase().includes(term)
    );

    filtered.forEach(region => {
      const item = document.createElement('div');
      item.className = `region-item ${region.id === this.selectedRegionId ? 'active' : ''}`;
      const color = region.color || this.getRoleColor(region.type);
      item.innerHTML = `
        <div class="region-item-info">
          <span class="region-color-indicator" style="background-color: ${color};"></span>
          <span>${region.name}</span>
        </div>
        <span class="region-meta-badge">${region.type}</span>
      `;

      item.addEventListener('click', () => {
        this.selectedRegionId = region.id;
        this.render();
        this.updateInspector();
      });

      this.regionsList.appendChild(item);
    });

    this.regionCount.textContent = this.regions.length;
  }

  // ==========================================
  // Persistence & Import / Export
  // ==========================================

  saveToStorage() {
    const data = {
      board: {
        name: this.board.name,
        width: this.board.width,
        height: this.board.height
      },
      regions: this.regions
    };
    try {
      localStorage.setItem('bgs_board_mapper_data', JSON.stringify(data));
    } catch (err) {
      console.warn('LocalStorage save failed:', err);
    }
  }

  loadFromStorage() {
    try {
      const raw = localStorage.getItem('bgs_board_mapper_data');
      if (!raw) return;
      const data = JSON.parse(raw);
      if (data.regions) this.regions = data.regions;
      if (data.board && data.board.width) {
        this.board.name = data.board.name;
        this.board.width = data.board.width;
        this.board.height = data.board.height;
      }
    } catch (err) {
      console.warn('LocalStorage load failed:', err);
    }
  }

  exportJSON() {
    const config = {
      version: '1.0',
      generatedFor: 'boardgamers.space',
      board: {
        image: this.board.name || 'pic153824.webp',
        width: this.board.width || 946,
        height: this.board.height || 653
      },
      regions: this.regions.map(r => ({
        id: r.id,
        name: r.name,
        type: r.type,
        color: r.color || this.getRoleColor(r.type),
        centroid: this.getCentroid(r.points),
        points: r.points,
        slots: r.slots && r.slots[0] ? [r.slots[0]] : [
          {
            id: `slot-1`,
            x: this.getCentroid(r.points).x,
            y: this.getCentroid(r.points).y,
            label: 'Slot 1',
            type: 'general'
          }
        ],
        notes: r.notes || ''
      }))
    };

    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(this.board.name || 'board').replace(/\.[^/.]+$/, '')}-regions.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  exportSVG() {
    if (!this.board.width) {
      alert('Please load a board image first.');
      return;
    }

    let svgContent = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.board.width} ${this.board.height}" width="${this.board.width}" height="${this.board.height}">
  <!-- Background Image Reference -->
  <image href="${this.board.name}" width="${this.board.width}" height="${this.board.height}" />

  <!-- Spaces Layer -->
  <g id="spaces" class="board-spaces">
`;

    this.regions.forEach(r => {
      const points = r.points.map(p => `${p[0]},${p[1]}`).join(' ');
      const color = r.color || this.getRoleColor(r.type);
      svgContent += `    <polygon id="${r.id}" data-id="${r.id}" data-name="${r.name}" data-type="${r.type}" points="${points}" fill="${color}33" stroke="${color}" stroke-width="2" />\n`;
    });

    svgContent += `  </g>\n\n  <!-- Piece Slots Layer (1 slot per space) -->\n  <g id="slots" class="piece-slots">\n`;

    this.regions.forEach(r => {
      if (r.slots && r.slots[0]) {
        const s = r.slots[0];
        svgContent += `    <g id="slot-${r.id}" data-space="${r.id}" transform="translate(${s.x}, ${s.y})">\n`;
        svgContent += `      <circle r="10" fill="#f59e0b44" stroke="#f59e0b" stroke-width="2" />\n`;
        svgContent += `    </g>\n`;
      }
    });

    svgContent += `  </g>\n</svg>`;

    const blob = new Blob([svgContent], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(this.board.name || 'board').replace(/\.[^/.]+$/, '')}-overlay.svg`;
    a.click();
    URL.revokeObjectURL(url);
  }

  importJSON(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = JSON.parse(e.target.result);
        if (data.regions && Array.isArray(data.regions)) {
          this.regions = data.regions;
          if (data.board) {
            if (data.board.width) this.board.width = data.board.width;
            if (data.board.height) this.board.height = data.board.height;
            if (data.board.image) this.board.name = data.board.image;
          }
          // Ensure each space has exactly 1 slot and correct colors
          this.regions.forEach(r => {
            this.syncSlotCentroid(r);
            if (!r.color) r.color = this.getRoleColor(r.type);
          });
          this.selectedRegionId = null;
          this.saveToStorage();
          this.render();
          this.updateUI();
          alert(`Successfully imported ${this.regions.length} spaces!`);
        } else {
          alert('Invalid JSON file format: missing "regions" array.');
        }
      } catch (err) {
        alert('Failed to parse JSON file: ' + err.message);
      }
    };
    reader.readAsText(file);
  }
}

// Initialize Application
window.addEventListener('DOMContentLoaded', () => {
  window.mapperApp = new BoardMapper();
});
