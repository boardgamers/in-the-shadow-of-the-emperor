const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const BUTTON_STEP = 1.25;
/** Pointer travel (px) before a press counts as a drag instead of a click. */
const DRAG_THRESHOLD = 6;

interface Point {
  x: number;
  y: number;
}

/**
 * Zooms and pans `canvas` inside `viewport` without affecting the rest of the page.
 * Offsets are fractions of the viewport size, so the view survives window resizes.
 * Returns the toolbar holding the zoom buttons.
 */
export function attachBoardZoom(viewport: HTMLElement, canvas: HTMLElement): HTMLElement {
  let zoom = MIN_ZOOM;
  let offsetX = 0;
  let offsetY = 0;

  const pointers = new Map<number, Point>();
  let pressStart: Point | undefined;
  let dragging = false;
  let suppressClick = false;

  const toolbar = document.createElement('div');
  toolbar.className = 'board-zoom-toolbar';

  const hint = document.createElement('span');
  hint.className = 'board-zoom-hint';
  hint.textContent = 'Ctrl + scroll or pinch to zoom, drag to move';

  const addButton = (text: string, label: string, onClick: () => void): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'board-zoom-button';
    button.textContent = text;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', onClick);
    toolbar.append(button);
    return button;
  };

  toolbar.append(hint);
  const outButton = addButton('−', 'Zoom board out', () => zoomAt(zoom / BUTTON_STEP, 0.5, 0.5));
  const resetButton = addButton('100%', 'Reset board zoom', () => zoomAt(MIN_ZOOM, 0.5, 0.5));
  const inButton = addButton('+', 'Zoom board in', () => zoomAt(zoom * BUTTON_STEP, 0.5, 0.5));

  function apply(): void {
    // Keep the board covering the whole viewport.
    offsetX = Math.min(0, Math.max(1 - zoom, offsetX));
    offsetY = Math.min(0, Math.max(1 - zoom, offsetY));
    const zoomed = zoom > MIN_ZOOM;
    canvas.style.transform = zoomed
      ? `translate(${offsetX * 100}%, ${offsetY * 100}%) scale(${zoom})`
      : '';
    viewport.classList.toggle('is-zoomed', zoomed);
    resetButton.textContent = `${Math.round(zoom * 100)}%`;
    outButton.disabled = !zoomed;
    resetButton.disabled = !zoomed;
    inButton.disabled = zoom >= MAX_ZOOM;
  }

  /** Zooms while keeping the board point under (fx, fy), given as viewport fractions, in place. */
  function zoomAt(nextZoom: number, fx: number, fy: number): void {
    let next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
    if (next < MIN_ZOOM + 0.005) next = MIN_ZOOM;
    offsetX = fx - ((fx - offsetX) * next) / zoom;
    offsetY = fy - ((fy - offsetY) * next) / zoom;
    zoom = next;
    apply();
  }

  function pinchState(): { x: number; y: number; distance: number } {
    const [a, b] = [...pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
  }

  // Ctrl + wheel is also what browsers send for a trackpad pinch. A plain wheel scrolls the page.
  viewport.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? e.deltaY : e.deltaY * 30;
    const bounds = viewport.getBoundingClientRect();
    zoomAt(
      zoom * Math.exp(-Math.max(-25, Math.min(25, delta)) * 0.01),
      (e.clientX - bounds.left) / bounds.width,
      (e.clientY - bounds.top) / bounds.height
    );
  }, { passive: false });

  // Stop the browser from claiming two-finger gestures as a page scroll or page zoom.
  const claimPinch = (e: TouchEvent) => {
    if (e.touches.length > 1 && e.cancelable) e.preventDefault();
  };
  viewport.addEventListener('touchstart', claimPinch, { passive: false });
  viewport.addEventListener('touchmove', claimPinch, { passive: false });

  viewport.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.isPrimary) {
      pointers.clear();
      suppressClick = false;
      dragging = false;
      pressStart = { x: e.clientX, y: e.clientY };
    }
    if (pointers.size < 2) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) suppressClick = true;
  });

  viewport.addEventListener('pointermove', (e) => {
    const previous = pointers.get(e.pointerId);
    if (!previous) return;
    // The button was released outside the board before a drag started.
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      endPointer(e);
      return;
    }
    const bounds = viewport.getBoundingClientRect();
    const current = { x: e.clientX, y: e.clientY };

    if (pointers.size === 2) {
      const before = pinchState();
      pointers.set(e.pointerId, current);
      const after = pinchState();
      offsetX += (after.x - before.x) / bounds.width;
      offsetY += (after.y - before.y) / bounds.height;
      zoomAt(
        before.distance > 0 ? (zoom * after.distance) / before.distance : zoom,
        (after.x - bounds.left) / bounds.width,
        (after.y - bounds.top) / bounds.height
      );
      return;
    }

    if (!dragging) {
      if (zoom === MIN_ZOOM || !pressStart) return;
      if (Math.hypot(current.x - pressStart.x, current.y - pressStart.y) < DRAG_THRESHOLD) return;
      dragging = true;
      suppressClick = true;
      // Captured only now, so plain clicks still reach the board spaces.
      viewport.setPointerCapture(e.pointerId);
      viewport.classList.add('is-dragging');
    }
    pointers.set(e.pointerId, current);
    offsetX += (current.x - previous.x) / bounds.width;
    offsetY += (current.y - previous.y) / bounds.height;
    apply();
  });

  function endPointer(e: PointerEvent): void {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      dragging = false;
      pressStart = undefined;
      viewport.classList.remove('is-dragging');
    }
  }
  viewport.addEventListener('pointerup', endPointer);
  viewport.addEventListener('pointercancel', endPointer);

  // A drag or pinch must not select the space it ends on.
  viewport.addEventListener('click', (e) => {
    if (!suppressClick) return;
    suppressClick = false;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  apply();
  return toolbar;
}
