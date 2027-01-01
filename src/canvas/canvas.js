const SVG_NS = "http://www.w3.org/2000/svg";

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2.0;
export const DEFAULT_ZOOM = 1.0;
export const ZOOM_STEP = 0.15;
export const GRID_SIZE = 16;
export const KEYBOARD_PAN_STEP = 16;
export const KEYBOARD_PAN_FAST_STEP = 64;
const FIT_PADDING = 32;

let instanceCounter = 0;

/**
 * Clamp a zoom factor to the supported [0.25x, 2.0x] range.
 * @param {number} zoom
 * @returns {number}
 */
export function clampZoom(zoom) {
  if (!Number.isFinite(zoom)) {
    return DEFAULT_ZOOM;
  }
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/**
 * Snap a coordinate value to the nearest grid increment.
 * @param {number} value
 * @param {number} [gridSize]
 * @returns {number}
 */
export function snapValue(value, gridSize = GRID_SIZE) {
  if (!Number.isFinite(value) || !Number.isFinite(gridSize) || gridSize <= 0) {
    return value;
  }
  return Math.round(value / gridSize) * gridSize || 0;
}

function createSvgElement(doc, tag, attrs = {}) {
  const el = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function createHtmlElement(doc, tag, attrs = {}, textContent) {
  const el = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  if (textContent !== undefined) {
    el.textContent = textContent;
  }
  return el;
}

/**
 * Create an accessible SVG Architecture Canvas viewport with pan, zoom, and 16px grid snapping.
 *
 * @param {HTMLElement} container
 * @param {object} [options]
 * @param {Document} [options.document]
 * @param {Window} [options.window]
 * @param {boolean} [options.snapEnabled]
 * @param {number} [options.zoom]
 * @param {number} [options.panX]
 * @param {number} [options.panY]
 * @param {(state: { panX: number, panY: number, zoom: number, snapEnabled: boolean, reducedMotion: boolean }) => void} [options.onViewChange]
 * @param {() => { x: number, y: number, width: number, height: number } | null} [options.getContentBounds]
 */
export function createCanvas(container, options = {}) {
  if (!container) {
    throw new Error("createCanvas requires a container element.");
  }

  const doc = options.document ?? document;
  const win = options.window ?? (typeof window !== "undefined" ? window : undefined);
  const instanceId = ++instanceCounter;
  const patternId = `nf-canvas-grid-${instanceId}`;
  const instructionsId = `nf-canvas-instructions-${instanceId}`;

  const motionQuery = win?.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;

  const state = {
    panX: Number.isFinite(options.panX) ? options.panX : 0,
    panY: Number.isFinite(options.panY) ? options.panY : 0,
    zoom: clampZoom(options.zoom ?? DEFAULT_ZOOM),
    snapEnabled: options.snapEnabled ?? true,
    reducedMotion: Boolean(motionQuery?.matches)
  };

  const root = createHtmlElement(doc, "div", {
    class: "nf-canvas-shell",
    "data-reduced-motion": String(state.reducedMotion)
  });

  // Toolbar
  const toolbar = createHtmlElement(doc, "div", {
    class: "nf-canvas-toolbar",
    role: "toolbar",
    "aria-label": "Canvas viewport controls"
  });

  const zoomOutBtn = createHtmlElement(
    doc,
    "button",
    { type: "button", class: "nf-canvas-btn", "aria-label": "Zoom out" },
    "-"
  );
  const zoomReadoutBtn = createHtmlElement(
    doc,
    "button",
    {
      type: "button",
      class: "nf-canvas-btn nf-canvas-zoom-readout",
      "aria-label": "Reset zoom to 100%"
    },
    "100%"
  );
  const zoomInBtn = createHtmlElement(
    doc,
    "button",
    { type: "button", class: "nf-canvas-btn", "aria-label": "Zoom in" },
    "+"
  );
  const fitBtn = createHtmlElement(
    doc,
    "button",
    { type: "button", class: "nf-canvas-btn", "aria-label": "Zoom to fit" },
    "Fit"
  );
  const snapBtn = createHtmlElement(
    doc,
    "button",
    {
      type: "button",
      class: "nf-canvas-btn",
      "aria-label": "Snap to 16px grid",
      "aria-pressed": String(state.snapEnabled)
    },
    "Snap: 16px"
  );

  toolbar.append(zoomOutBtn, zoomReadoutBtn, zoomInBtn, fitBtn, snapBtn);

  // Screen reader instructions and live announcements
  const instructions = createHtmlElement(
    doc,
    "p",
    { id: instructionsId, class: "nf-sr-only" },
    "Interactive architecture canvas. Drag background to pan, scroll to zoom, or use Arrow keys to pan, plus and minus to zoom, 0 to reset, F to fit, and G to toggle 16 pixel grid snapping."
  );

  const liveRegion = createHtmlElement(doc, "div", {
    class: "nf-sr-only",
    role: "status",
    "aria-live": "polite"
  });

  // SVG viewport
  const svg = createSvgElement(doc, "svg", {
    class: "nf-canvas-svg",
    tabindex: "0",
    role: "application",
    "aria-label": "Architecture canvas",
    "aria-roledescription": "interactive canvas",
    "aria-describedby": instructionsId
  });

  const defs = createSvgElement(doc, "defs");
  const pattern = createSvgElement(doc, "pattern", {
    id: patternId,
    width: GRID_SIZE,
    height: GRID_SIZE,
    patternUnits: "userSpaceOnUse"
  });
  const gridPath = createSvgElement(doc, "path", {
    d: `M ${GRID_SIZE} 0 L 0 0 0 ${GRID_SIZE}`,
    fill: "none",
    stroke: "var(--color-border)",
    "stroke-width": "1",
    "vector-effect": "non-scaling-stroke",
    opacity: "0.7"
  });
  pattern.append(gridPath);
  defs.append(pattern);

  const gridRect = createSvgElement(doc, "rect", {
    class: "nf-canvas-grid",
    x: "0",
    y: "0",
    width: "100%",
    height: "100%",
    fill: `url(#${patternId})`
  });

  const viewportLayer = createSvgElement(doc, "g", {
    class: "nf-canvas-viewport"
  });
  const contentLayer = createSvgElement(doc, "g", {
    class: "nf-canvas-content"
  });
  viewportLayer.append(contentLayer);
  svg.append(defs, gridRect, viewportLayer);

  root.append(toolbar, instructions, liveRegion, svg);
  container.append(root);

  function announce(message) {
    liveRegion.textContent = message;
  }

  function getSvgRect() {
    if (typeof svg.getBoundingClientRect === "function") {
      return svg.getBoundingClientRect();
    }
    return { left: 0, top: 0, width: 800, height: 600 };
  }

  function applyTransform() {
    const transform = `translate(${state.panX}, ${state.panY}) scale(${state.zoom})`;
    viewportLayer.setAttribute("transform", transform);
    pattern.setAttribute("patternTransform", transform);

    const pct = Math.round(state.zoom * 100);
    zoomReadoutBtn.textContent = `${pct}%`;
    zoomOutBtn.disabled = state.zoom <= MIN_ZOOM;
    zoomInBtn.disabled = state.zoom >= MAX_ZOOM;
    snapBtn.setAttribute("aria-pressed", String(state.snapEnabled));
    root.setAttribute("data-reduced-motion", String(state.reducedMotion));

    options.onViewChange?.({ ...state });
  }

  function screenToSvg(clientX, clientY) {
    const rect = getSvgRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - state.panX) / state.zoom,
      y: (sy - state.panY) / state.zoom
    };
  }

  function svgToScreen(svgX, svgY) {
    const rect = getSvgRect();
    return {
      x: rect.left + svgX * state.zoom + state.panX,
      y: rect.top + svgY * state.zoom + state.panY
    };
  }

  function setPan(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    state.panX = x;
    state.panY = y;
    applyTransform();
  }

  function panBy(dx, dy) {
    setPan(state.panX + dx, state.panY + dy);
  }

  function setZoom(nextZoom, anchorLocal) {
    const clamped = clampZoom(nextZoom);
    if (clamped === state.zoom) {
      return;
    }
    const rect = getSvgRect();
    const ax = anchorLocal?.x ?? rect.width / 2;
    const ay = anchorLocal?.y ?? rect.height / 2;

    const worldX = (ax - state.panX) / state.zoom;
    const worldY = (ay - state.panY) / state.zoom;

    state.zoom = clamped;
    state.panX = ax - worldX * clamped;
    state.panY = ay - worldY * clamped;
    applyTransform();
  }

  function zoomIn() {
    setZoom(state.zoom + ZOOM_STEP);
    announce(`Zoom ${Math.round(state.zoom * 100)}%`);
  }

  function zoomOut() {
    setZoom(state.zoom - ZOOM_STEP);
    announce(`Zoom ${Math.round(state.zoom * 100)}%`);
  }

  function resetView() {
    state.panX = 0;
    state.panY = 0;
    state.zoom = DEFAULT_ZOOM;
    applyTransform();
    announce("View reset to 100%");
  }

  function zoomToFit(explicitBounds) {
    const bounds =
      explicitBounds ??
      options.getContentBounds?.() ??
      (typeof contentLayer.getBBox === "function" ? contentLayer.getBBox() : null);

    if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
      resetView();
      return;
    }

    const rect = getSvgRect();
    const availW = Math.max(1, rect.width - FIT_PADDING * 2);
    const availH = Math.max(1, rect.height - FIT_PADDING * 2);
    const targetZoom = clampZoom(Math.min(availW / bounds.width, availH / bounds.height));

    const centerX = bounds.x + bounds.width / 2;
    const centerY = bounds.y + bounds.height / 2;

    state.zoom = targetZoom;
    state.panX = rect.width / 2 - centerX * targetZoom;
    state.panY = rect.height / 2 - centerY * targetZoom;
    applyTransform();
    announce(`Zoomed to fit at ${Math.round(state.zoom * 100)}%`);
  }

  function setSnapEnabled(enabled) {
    state.snapEnabled = Boolean(enabled);
    applyTransform();
    announce(state.snapEnabled ? "Snap to 16px grid enabled" : "Snap to grid disabled");
  }

  function toggleSnap() {
    setSnapEnabled(!state.snapEnabled);
  }

  function snapPoint(point) {
    if (!state.snapEnabled) {
      return { x: point.x, y: point.y };
    }
    return {
      x: snapValue(point.x, GRID_SIZE),
      y: snapValue(point.y, GRID_SIZE)
    };
  }

  // Pointer drag pan
  let activeDrag = null;

  function isPanTarget(event) {
    if (event.button === 1) {
      return true;
    }
    if (event.button !== 0) {
      return false;
    }
    return event.target === svg || event.target === gridRect;
  }

  function handlePointerDown(event) {
    if (!isPanTarget(event)) {
      return;
    }
    activeDrag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originPanX: state.panX,
      originPanY: state.panY
    };
    svg.setAttribute("data-panning", "true");
    svg.setPointerCapture?.(event.pointerId);
  }

  function handlePointerMove(event) {
    if (!activeDrag || event.pointerId !== activeDrag.pointerId) {
      return;
    }
    const dx = event.clientX - activeDrag.startX;
    const dy = event.clientY - activeDrag.startY;
    setPan(activeDrag.originPanX + dx, activeDrag.originPanY + dy);
  }

  function endDrag(event) {
    if (!activeDrag || event.pointerId !== activeDrag.pointerId) {
      return;
    }
    svg.removeAttribute("data-panning");
    svg.releasePointerCapture?.(event.pointerId);
    activeDrag = null;
  }

  // Wheel zoom
  function handleWheel(event) {
    event.preventDefault();
    const rect = getSvgRect();
    const anchor = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top
    };
    const scaleFactor = Math.exp(-event.deltaY * 0.0015);
    setZoom(state.zoom * scaleFactor, anchor);
  }

  // Keyboard controls
  function handleKeyDown(event) {
    const step = event.shiftKey ? KEYBOARD_PAN_FAST_STEP : KEYBOARD_PAN_STEP;
    switch (event.key) {
      case "ArrowUp":
        event.preventDefault();
        panBy(0, step);
        break;
      case "ArrowDown":
        event.preventDefault();
        panBy(0, -step);
        break;
      case "ArrowLeft":
        event.preventDefault();
        panBy(step, 0);
        break;
      case "ArrowRight":
        event.preventDefault();
        panBy(-step, 0);
        break;
      case "+":
      case "=":
        event.preventDefault();
        zoomIn();
        break;
      case "-":
      case "_":
        event.preventDefault();
        zoomOut();
        break;
      case "0":
        event.preventDefault();
        resetView();
        break;
      case "f":
      case "F":
        event.preventDefault();
        zoomToFit();
        break;
      case "g":
      case "G":
        event.preventDefault();
        toggleSnap();
        break;
      default:
        break;
    }
  }

  function handleMotionChange(event) {
    state.reducedMotion = Boolean(event.matches);
    root.setAttribute("data-reduced-motion", String(state.reducedMotion));
    options.onViewChange?.({ ...state });
  }

  // Wire listeners
  svg.addEventListener("pointerdown", handlePointerDown);
  svg.addEventListener("pointermove", handlePointerMove);
  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);
  svg.addEventListener("wheel", handleWheel, { passive: false });
  svg.addEventListener("keydown", handleKeyDown);

  zoomOutBtn.addEventListener("click", zoomOut);
  zoomInBtn.addEventListener("click", zoomIn);
  zoomReadoutBtn.addEventListener("click", resetView);
  fitBtn.addEventListener("click", () => zoomToFit());
  snapBtn.addEventListener("click", toggleSnap);
  motionQuery?.addEventListener?.("change", handleMotionChange);

  applyTransform();

  function destroy() {
    svg.removeEventListener("pointerdown", handlePointerDown);
    svg.removeEventListener("pointermove", handlePointerMove);
    svg.removeEventListener("pointerup", endDrag);
    svg.removeEventListener("pointercancel", endDrag);
    svg.removeEventListener("wheel", handleWheel);
    svg.removeEventListener("keydown", handleKeyDown);

    zoomOutBtn.removeEventListener("click", zoomOut);
    zoomInBtn.removeEventListener("click", zoomIn);
    zoomReadoutBtn.removeEventListener("click", resetView);
    fitBtn.removeEventListener("click", zoomToFit);
    snapBtn.removeEventListener("click", toggleSnap);
    motionQuery?.removeEventListener?.("change", handleMotionChange);
  }

  return {
    root,
    svg,
    contentLayer,
    getState: () => ({ ...state }),
    setPan,
    panBy,
    setZoom,
    zoomIn,
    zoomOut,
    resetView,
    zoomToFit,
    setSnapEnabled,
    toggleSnap,
    snapPoint,
    screenToSvg,
    svgToScreen,
    destroy
  };
}
