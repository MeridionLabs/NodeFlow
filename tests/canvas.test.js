import test from "node:test";
import assert from "node:assert/strict";
import {
  createCanvas,
  clampZoom,
  snapValue,
  MIN_ZOOM,
  MAX_ZOOM,
  GRID_SIZE
} from "../src/canvas/canvas.js";

function createMockDom({
  reducedMotion = false,
  rect = { left: 10, top: 20, width: 800, height: 600 }
} = {}) {
  function makeElement(tag, namespace = null) {
    const listeners = new Map();
    const attrs = new Map();
    const el = {
      tagName: tag,
      namespace,
      children: [],
      textContent: "",
      disabled: false,
      setAttribute(key, value) {
        attrs.set(key, String(value));
      },
      getAttribute(key) {
        return attrs.has(key) ? attrs.get(key) : null;
      },
      removeAttribute(key) {
        attrs.delete(key);
      },
      append(...nodes) {
        this.children.push(...nodes);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) {
          listeners.set(type, new Set());
        }
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      dispatch(type, event = {}) {
        const evt = {
          target: el,
          preventDefaultCalled: false,
          preventDefault() {
            this.preventDefaultCalled = true;
          },
          ...event
        };
        for (const fn of listeners.get(type) ?? []) {
          fn(evt);
        }
        return evt;
      },
      getBoundingClientRect() {
        return rect;
      },
      listenerCount(type) {
        return listeners.get(type)?.size ?? 0;
      }
    };
    return el;
  }

  const doc = {
    createElement: (tag) => makeElement(tag, null),
    createElementNS: (ns, tag) => makeElement(tag, ns)
  };

  let motionListener = null;
  const win = {
    matchMedia(query) {
      assert.equal(query, "(prefers-reduced-motion: reduce)");
      return {
        matches: reducedMotion,
        addEventListener(type, fn) {
          if (type === "change") {
            motionListener = fn;
          }
        },
        removeEventListener(type, fn) {
          if (type === "change" && motionListener === fn) {
            motionListener = null;
          }
        }
      };
    },
    triggerMotionChange(matches) {
      motionListener?.({ matches });
    }
  };

  const container = makeElement("div");
  return { doc, win, container };
}

test("clampZoom and snapValue enforce bounds and 16px grid", () => {
  assert.equal(clampZoom(0.1), MIN_ZOOM);
  assert.equal(clampZoom(5), MAX_ZOOM);
  assert.equal(clampZoom(1.25), 1.25);
  assert.equal(clampZoom(Number.NaN), 1);

  assert.equal(snapValue(0), 0);
  assert.equal(snapValue(-1), 0);
  assert.equal(snapValue(9), GRID_SIZE);
  assert.equal(snapValue(23), GRID_SIZE);
  assert.equal(snapValue(25), GRID_SIZE * 2);
  assert.equal(snapValue(-25), -GRID_SIZE * 2);
});

test("createCanvas mounts accessible SVG with grid pattern and toolbar", () => {
  const { doc, win, container } = createMockDom();
  const canvas = createCanvas(container, { document: doc, window: win });

  assert.equal(canvas.svg.getAttribute("role"), "application");
  assert.equal(canvas.svg.getAttribute("tabindex"), "0");
  assert.equal(canvas.svg.getAttribute("aria-label"), "Architecture canvas");
  assert.ok(canvas.svg.getAttribute("aria-describedby"));

  const defs = canvas.svg.children[0];
  const pattern = defs.children[0];
  assert.equal(pattern.tagName, "pattern");
  assert.equal(pattern.getAttribute("width"), "16");
  assert.equal(pattern.getAttribute("height"), "16");
  assert.equal(canvas.getState().zoom, 1);
  assert.equal(canvas.getState().snapEnabled, true);

  canvas.destroy();
});

test("screenToSvg and svgToScreen convert coordinates accurately under pan and zoom", () => {
  const { doc, win, container } = createMockDom({
    rect: { left: 100, top: 50, width: 800, height: 600 }
  });
  const canvas = createCanvas(container, {
    document: doc,
    window: win,
    panX: 40,
    panY: -20,
    zoom: 1.5
  });

  const svgPt = canvas.screenToSvg(290, 180);
  // local = (190, 130); svg = ((190 - 40) / 1.5, (130 - (-20)) / 1.5) = (100, 100)
  assert.equal(svgPt.x, 100);
  assert.equal(svgPt.y, 100);

  const screenPt = canvas.svgToScreen(100, 100);
  assert.equal(screenPt.x, 290);
  assert.equal(screenPt.y, 180);

  canvas.destroy();
});

test("pointer drag pans background and wheel zooms around cursor within 0.25x-2.0x", () => {
  const { doc, win, container } = createMockDom({
    rect: { left: 0, top: 0, width: 800, height: 600 }
  });
  const canvas = createCanvas(container, { document: doc, window: win });

  // Pan via pointer drag on SVG background
  canvas.svg.dispatch("pointerdown", { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
  canvas.svg.dispatch("pointermove", { pointerId: 1, clientX: 150, clientY: 130 });
  canvas.svg.dispatch("pointerup", { pointerId: 1, clientX: 150, clientY: 130 });
  assert.deepEqual({ x: canvas.getState().panX, y: canvas.getState().panY }, { x: 50, y: 30 });

  // Wheel zoom around (200, 150) keeps the world point under cursor fixed
  const before = canvas.screenToSvg(200, 150);
  const wheelEvt = canvas.svg.dispatch("wheel", { clientX: 200, clientY: 150, deltaY: -200 });
  assert.equal(wheelEvt.preventDefaultCalled, true);
  const after = canvas.screenToSvg(200, 150);
  assert.ok(Math.abs(before.x - after.x) < 1e-6);
  assert.ok(Math.abs(before.y - after.y) < 1e-6);
  assert.ok(canvas.getState().zoom > 1);
  assert.ok(canvas.getState().zoom <= MAX_ZOOM);

  // Extreme wheel out clamps at MIN_ZOOM
  canvas.svg.dispatch("wheel", { clientX: 200, clientY: 150, deltaY: 50000 });
  assert.equal(canvas.getState().zoom, MIN_ZOOM);

  canvas.destroy();
});

test("zoomToFit, snap-to-grid toggle, keyboard controls, and reduced motion", () => {
  const { doc, win, container } = createMockDom({
    reducedMotion: true,
    rect: { left: 0, top: 0, width: 800, height: 600 }
  });
  const canvas = createCanvas(container, { document: doc, window: win });
  assert.equal(canvas.getState().reducedMotion, true);
  assert.equal(canvas.root.getAttribute("data-reduced-motion"), "true");

  win.triggerMotionChange(false);
  assert.equal(canvas.getState().reducedMotion, false);

  // Snap toggle
  assert.deepEqual(canvas.snapPoint({ x: 18, y: 31 }), { x: 16, y: 32 });
  canvas.svg.dispatch("keydown", { key: "g" });
  assert.equal(canvas.getState().snapEnabled, false);
  assert.deepEqual(canvas.snapPoint({ x: 18, y: 31 }), { x: 18, y: 31 });

  // Keyboard pan & zoom
  canvas.svg.dispatch("keydown", { key: "ArrowRight", shiftKey: true });
  assert.equal(canvas.getState().panX, -64);
  canvas.svg.dispatch("keydown", { key: "+" });
  assert.ok(canvas.getState().zoom > 1);
  canvas.svg.dispatch("keydown", { key: "0" });
  assert.equal(canvas.getState().zoom, 1);
  assert.equal(canvas.getState().panX, 0);

  // Zoom to fit
  canvas.zoomToFit({ x: 100, y: 100, width: 400, height: 300 });
  const fitState = canvas.getState();
  assert.ok(fitState.zoom > 1 && fitState.zoom <= MAX_ZOOM);

  canvas.destroy();
  assert.equal(canvas.svg.listenerCount("pointerdown"), 0);
  assert.equal(canvas.svg.listenerCount("wheel"), 0);
  assert.equal(canvas.svg.listenerCount("keydown"), 0);
});
