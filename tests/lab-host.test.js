import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { openLab } from "../src/ui/lab-host.js";

class FakeElement {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.attributes = {};
    this.className = "";
    this.value = "";
  }

  get textContent() {
    return this.value + this.children.map((child) => child.textContent).join(" ");
  }

  set textContent(value) {
    this.value = String(value);
    this.children = [];
  }

  append(...nodes) {
    this.children.push(...nodes);
  }

  replaceChildren(...nodes) {
    this.value = "";
    this.children = [...nodes];
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }

  focus() {
    this.focused = true;
  }
}

function fakeDocument() {
  const doc = {
    title: "",
    createElement(tag) {
      return new FakeElement(tag, this);
    }
  };
  return doc;
}

function findAll(node, predicate, found = []) {
  if (predicate(node)) found.push(node);
  for (const child of node.children) findAll(child, predicate, found);
  return found;
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function metadata(id, extra = {}) {
  return {
    id,
    title: "Lab " + id,
    category: "caching",
    difficulty: "beginner",
    estimatedMinutes: 10,
    summary: "A summary of the lab.",
    ...extra
  };
}

function response(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return data;
    }
  };
}

function fakeFetch({ catalog = [], meta = (id) => metadata(id) } = {}) {
  const calls = [];
  async function fetcher(input) {
    const url = new URL(String(input));
    calls.push(url);
    if (url.pathname.endsWith("/data/catalog.json")) {
      return catalog === null ? response(null, 500) : response(catalog);
    }
    const match = url.pathname.match(/\/src\/labs\/([^/]+)\/meta\.json$/);
    assert.ok(match, "Unexpected fetch: " + url);
    const data = meta(match[1]);
    return data === null ? response(null, 404) : response(data);
  }
  fetcher.calls = calls;
  return fetcher;
}

function setup(fetchOptions) {
  const doc = fakeDocument();
  const container = doc.createElement("section");
  return { doc, container, fetch: fakeFetch(fetchOptions) };
}

function assertFallback(container, pattern) {
  assert.match(container.textContent, pattern);
  const links = findAll(container, (node) => node.tagName === "A");
  assert.equal(links.length, 1);
  assert.equal(links[0].href, "#/");
  assert.equal(links[0].textContent, "Back to the catalog");
}

test("invalid lab ids are rejected before any fetch or import", async () => {
  const invalid = [
    "",
    "..",
    "../sim",
    "a/b",
    "a\\b",
    "%2e%2e",
    "Uppercase",
    "with space",
    "lab.js",
    "lab?x=1",
    "lab#hash",
    "<script>",
    undefined,
    null,
    42
  ];
  invalid.push("lab" + String.fromCharCode(10));

  for (const id of invalid) {
    const { container, fetch } = setup();
    let imports = 0;
    const lab = openLab(container, id, {
      fetch,
      loadView: async () => {
        imports++;
        return {};
      }
    });
    await lab.ready;
    assert.equal(fetch.calls.length, 0, String(id));
    assert.equal(imports, 0, String(id));
    assertFallback(container, /Invalid lab link/);
  }
});

test("loads metadata and mounts the view, then cleans up only once", async () => {
  const { container, fetch, doc } = setup({
    meta: (id) => metadata(id, { title: "<img src=x onerror=alert(1)>" })
  });
  let cleaned = 0;
  let received;
  let loaded;
  const lab = openLab(container, "cache-lru-2", {
    fetch,
    loadView: async (id) => {
      assert.equal(id, "cache-lru-2");
      return {
        mount(target, context) {
          received = context;
          const node = doc.createElement("button");
          node.textContent = "Interactive control";
          target.append(node);
          return () => {
            cleaned++;
          };
        }
      };
    },
    onLoad(meta) {
      loaded = meta;
    }
  });
  await lab.ready;

  assert.equal(received.id, "cache-lru-2");
  assert.equal(received.meta.summary, "A summary of the lab.");
  assert.equal(loaded, received.meta);
  assert.match(container.textContent, /Interactive control/);
  assert.match(container.textContent, /<img src=x onerror=alert\(1\)>/);
  assert.equal(findAll(container, (node) => node.tagName === "IMG").length, 0);
  assert.equal(container.attributes["aria-busy"], "false");
  assert.deepEqual(
    fetch.calls.map((url) => url.href).sort(),
    [
      new URL("../data/catalog.json", import.meta.url).href,
      new URL("../src/labs/cache-lru-2/meta.json", import.meta.url).href
    ].sort()
  );

  lab.unmount();
  lab.unmount();
  assert.equal(cleaned, 1);
  assert.equal(container.textContent, "");
});

test("supports default exports, lab-specific mount exports, and no cleanup", async () => {
  const mount = (target) => {
    target.textContent = "Mounted";
  };
  for (const view of [{ default: mount }, { mountLoadBalancerView: mount }]) {
    const { container, fetch } = setup();
    const lab = openLab(container, "example", { fetch, loadView: async () => view });
    await lab.ready;
    assert.match(container.textContent, /Mounted/);
    assert.doesNotThrow(() => lab.unmount());
  }
});

test("calls an exported unmount function when mounting returns no cleanup", async () => {
  const { container, fetch } = setup();
  let unmounted = 0;
  const lab = openLab(container, "example", {
    fetch,
    loadView: async () => ({
      mount() {},
      unmount() {
        unmounted++;
      }
    })
  });
  await lab.ready;
  lab.unmount();
  assert.equal(unmounted, 1);
});

test("coming soon labs in the catalog or metadata show a fallback without importing", async () => {
  const cases = [
    {
      catalog: [{ id: "example", title: "Future Lab", status: "coming soon" }],
      meta: () => null
    },
    { meta: (id) => metadata(id, { status: "coming soon" }) }
  ];
  for (const options of cases) {
    const { container, fetch } = setup(options);
    let imported = false;
    const lab = openLab(container, "example", {
      fetch,
      loadView: async () => {
        imported = true;
        return {};
      }
    });
    await lab.ready;
    assert.equal(imported, false);
    assertFallback(container, /coming soon/);
  }
});

test("missing metadata, missing views, and views without a mount function show fallbacks", async () => {
  const missingMeta = setup({ meta: () => null });
  await openLab(missingMeta.container, "unknown", {
    fetch: missingMeta.fetch,
    loadView: async () => assert.fail("should not load a view")
  }).ready;
  assertFallback(missingMeta.container, /not available yet/);

  const loaders = [
    async () => {
      throw new Error("Failed to fetch dynamically imported module");
    },
    async () => ({})
  ];
  for (const loadView of loaders) {
    const { container, fetch } = setup();
    await openLab(container, "example", { fetch, loadView }).ready;
    assertFallback(container, /interactive view.*not available/);
  }
});

test("a lab still loads when the catalog is unavailable", async () => {
  const { container, fetch } = setup({ catalog: null });
  await openLab(container, "example", {
    fetch,
    loadView: async () => ({
      mount(target) {
        target.textContent = "Mounted directly";
      }
    })
  }).ready;
  assert.match(container.textContent, /Mounted directly/);
});

test("metadata and mounting errors show friendly fallbacks", async (t) => {
  t.mock.method(console, "error", () => {});
  const badMeta = setup({ meta: () => [] });
  await openLab(badMeta.container, "example", {
    fetch: badMeta.fetch,
    loadView: async () => assert.fail("should not load")
  }).ready;
  assertFallback(badMeta.container, /Could not load this lab/);

  const { container, fetch } = setup();
  await openLab(container, "example", {
    fetch,
    loadView: async () => ({
      mount(target) {
        target.textContent = "Partial view";
        throw new Error("Mount failed");
      }
    })
  }).ready;
  assertFallback(container, /Something went wrong while starting/);
  assert.doesNotMatch(container.textContent, /Partial view/);
});

test("leaving during metadata loading never starts a stale view", async () => {
  const { container, fetch } = setup();
  const gate = deferred();
  let imports = 0;
  const lab = openLab(container, "example", {
    fetch: async (url) => {
      await gate.promise;
      return fetch(url);
    },
    loadView: async () => {
      imports++;
      return {};
    }
  });
  lab.unmount();
  gate.resolve();
  await lab.ready;
  assert.equal(imports, 0);
  assert.equal(container.textContent, "");
});

test("leaving during import or asynchronous mounting prevents stale content", async () => {
  for (const stage of ["import", "mount"]) {
    const { container, fetch } = setup();
    const reached = deferred();
    const gate = deferred();
    let mounts = 0;
    let cleaned = 0;
    let loaded = false;
    const lab = openLab(container, "example", {
      fetch,
      loadView: async () => {
        if (stage === "import") {
          reached.resolve();
          await gate.promise;
        }
        return {
          async mount() {
            mounts++;
            if (stage === "mount") {
              reached.resolve();
              await gate.promise;
            }
            return () => {
              cleaned++;
            };
          }
        };
      },
      onLoad() {
        loaded = true;
      }
    });
    await reached.promise;
    lab.unmount();
    gate.resolve();
    await lab.ready;
    assert.equal(container.textContent, "");
    assert.equal(loaded, false);
    assert.equal(mounts, stage === "import" ? 0 : 1);
    assert.equal(cleaned, stage === "import" ? 0 : 1);
  }
});

test("the default loader performs a real dynamic import and handles a missing view", async () => {
  const { container, fetch } = setup();
  await openLab(container, "lab-that-does-not-exist-66", { fetch }).ready;
  assertFallback(container, /interactive view.*not available/);
  assert.equal(
    fs.existsSync(new URL("../src/labs/lab-that-does-not-exist-66", import.meta.url)),
    false
  );
});

test("main router mounts labs and runs cleanup when navigating between routes", async (t) => {
  const doc = fakeDocument();
  const app = doc.createElement("main");
  const listeners = new Map();
  const browser = {
    location: { hash: "#/labs/first" },
    addEventListener(name, listener) {
      listeners.set(name, listener);
    },
    removeEventListener(name) {
      listeners.delete(name);
    }
  };
  doc.getElementById = (id) => (id === "app" ? app : null);
  doc.querySelector = () => null;

  const fixtures = [];
  const suffix = Date.now().toString(36);
  const ids = ["test-first-" + suffix, "test-second-" + suffix];
  const cleanups = [];
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    fetch: globalThis.fetch
  };

  function restore(name, value) {
    if (value === undefined) delete globalThis[name];
    else globalThis[name] = value;
  }

  t.after(() => {
    for (const [name, value] of Object.entries(previous)) restore(name, value);
    for (const dir of fixtures) fs.rmSync(dir, { recursive: true, force: true });
    delete globalThis[Symbol.for("nodeflow-lab-test")];
  });

  globalThis[Symbol.for("nodeflow-lab-test")] = (id) => cleanups.push(id);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "nodeflow-lab-test-"));
  fixtures.push(temp);
  fs.cpSync(new URL("../src/", import.meta.url), path.join(temp, "src"), { recursive: true });
  fs.writeFileSync(path.join(temp, "package.json"), '{"type":"module"}');

  for (const id of ids) {
    const dir = new URL("src/labs/" + id + "/", pathToFileURL(temp + path.sep));
    fs.mkdirSync(dir);
    fixtures.push(dir);
    fs.writeFileSync(
      new URL("view.js", dir),
      "export function mount(container, { id }) {" +
        'container.textContent = "Live " + id;' +
        'return () => globalThis[Symbol.for("nodeflow-lab-test")](id);' +
        "}"
    );
  }

  globalThis.window = browser;
  globalThis.document = doc;
  globalThis.fetch = fakeFetch({
    catalog: [{ id: "future", title: "Future Lab", status: "coming soon" }],
    meta: (id) => (id === "future" ? null : metadata(id))
  });

  async function settle(pattern) {
    for (let i = 0; i < 100; i++) {
      if (pattern.test(app.textContent)) return;
      await delay(10);
    }
    assert.match(app.textContent, pattern);
  }

  function navigate(hash) {
    browser.location.hash = hash;
    listeners.get("hashchange")();
  }

  browser.location.hash = "#/labs/" + ids[0];
  await import(pathToFileURL(path.join(temp, "src", "main.js")).href);
  await settle(new RegExp("Live " + ids[0]));
  assert.equal(doc.title, "Lab " + ids[0] + " · Lab · NodeFlow");

  navigate("#/labs/" + ids[1]);
  await settle(new RegExp("Live " + ids[1]));
  assert.deepEqual(cleanups, [ids[0]]);

  navigate("#/labs/future");
  await settle(/coming soon/);
  assert.deepEqual(cleanups, ids);

  navigate("#/labs/" + ids[0]);
  await settle(new RegExp("Live " + ids[0]));

  navigate("#/canvas");
  await settle(/architecture canvas/);
  assert.deepEqual(cleanups, [...ids, ids[0]]);

  navigate("#/labs/..%2F..%2Fsim");
  await settle(/Invalid lab link/);

  navigate("#/labs/" + ids[1]);
  await settle(new RegExp("Live " + ids[1]));
  navigate("#/");
  await settle(/Starter Catalog/);
  assert.deepEqual(cleanups, [...ids, ids[0], ids[1]]);
});
