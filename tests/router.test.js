import test from "node:test";
import assert from "node:assert/strict";
import { parseRoute, startRouter } from "../src/router.js";

test("empty hash and #/ are the catalog home", () => {
  assert.deepEqual(parseRoute(""), { name: "home", params: {} });
  assert.deepEqual(parseRoute("#"), { name: "home", params: {} });
  assert.deepEqual(parseRoute("#/"), { name: "home", params: {} });
  assert.deepEqual(parseRoute("/"), { name: "home", params: {} });
});

test("lab, canvas, case, and calc routes capture only their own shape", () => {
  assert.deepEqual(parseRoute("#/labs/rate-limiter-token-bucket"), {
    name: "lab",
    params: { id: "rate-limiter-token-bucket" }
  });
  assert.deepEqual(parseRoute("#/labs/a%20b"), { name: "lab", params: { id: "a b" } });
  assert.deepEqual(parseRoute("#/canvas"), { name: "canvas", params: {} });
  assert.deepEqual(parseRoute("#/canvas/"), { name: "canvas", params: {} });
  assert.deepEqual(parseRoute("#/cases/url-shortener"), {
    name: "case",
    params: { id: "url-shortener" }
  });
  assert.deepEqual(parseRoute("#/calc"), { name: "calc", params: {} });
  assert.deepEqual(parseRoute("#/calc?x=1"), { name: "calc", params: {} });
});

test("unknown, incomplete, and over-long hashes are a 404 route", () => {
  assert.deepEqual(parseRoute("#/missing"), { name: "notFound", params: { path: "/missing" } });
  assert.deepEqual(parseRoute("#/labs"), { name: "notFound", params: { path: "/labs" } });
  assert.deepEqual(parseRoute("#/cases"), { name: "notFound", params: { path: "/cases" } });
  assert.deepEqual(parseRoute("#/canvas/extra"), {
    name: "notFound",
    params: { path: "/canvas/extra" }
  });
  assert.equal(parseRoute("#/labs/%").name, "notFound");
});

test("router emits on startup and hash history changes, and removes its listener", () => {
  const previousWindow = globalThis.window;
  const listeners = new Map();
  const browser = {
    location: { hash: "#/" },
    addEventListener: (name, listener) => listeners.set(name, listener),
    removeEventListener: (name) => listeners.delete(name)
  };
  globalThis.window = browser;
  try {
    const routes = [];
    const stop = startRouter((route) => routes.push(route.name));
    for (const hash of ["#/canvas", "#/labs/example", "#/canvas", "#/"]) {
      browser.location.hash = hash;
      listeners.get("hashchange")?.();
    }
    assert.deepEqual(routes, ["home", "canvas", "lab", "canvas", "home"]);
    stop();
    browser.location.hash = "#/calc";
    listeners.get("hashchange")?.();
    assert.equal(routes.length, 5);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
