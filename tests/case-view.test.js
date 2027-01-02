import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { openCase } from "../src/ui/case-view.js";

class FakeElement {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.attributes = {};
    this.listeners = new Map();
    this.value = "";
    this.checked = false;
    this.className = "";
  }

  get textContent() {
    return this.value + this.children.map((child) => child.textContent).join(" ");
  }

  set textContent(value) {
    this.value = String(value);
    this.children = [];
  }

  append(...children) {
    this.children.push(...children);
  }

  replaceChildren(...children) {
    this.value = "";
    this.children = [...children];
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }

  addEventListener(name, fn) {
    this.listeners.set(name, fn);
  }

  removeEventListener(name, fn) {
    if (this.listeners.get(name) === fn) this.listeners.delete(name);
  }

  change(checked) {
    this.checked = checked;
    this.listeners.get("change")?.({ target: this });
  }

  focus() {
    this.focused = true;
  }
}

function fakeDocument() {
  return {
    title: "",
    createElement(tag) {
      return new FakeElement(tag, this);
    }
  };
}

function findAll(node, predicate) {
  return [
    ...(predicate(node) ? [node] : []),
    ...node.children.flatMap((child) => findAll(child, predicate))
  ];
}

function tags(node, tag) {
  return findAll(node, (child) => child.tagName === tag.toUpperCase());
}

function status(node) {
  return findAll(node, (child) => child.attributes.role === "status");
}

function isBusy(node) {
  return findAll(node, (child) => child.attributes["aria-busy"] === "true").length > 0;
}

function response(data, code = 200) {
  return {
    status: code,
    ok: code >= 200 && code < 300,
    async json() {
      return data;
    }
  };
}

function setup(fetch) {
  const doc = fakeDocument();
  const container = doc.createElement("section");
  return { doc, container, fetch };
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const caseData = JSON.parse(
  await readFile(new URL("../cases/url-shortener.json", import.meta.url))
);
const fixture = (extra = {}) => ({
  id: "sample",
  title: "Sample case",
  domain: "systems",
  difficulty: "Medium",
  scaleTargets: { users: 100, notes: "Daily users" },
  requirements: { functional: ["Read"], nonFunctional: ["Fast"], outOfScope: ["Payments"] },
  apiSketch: [{ method: "GET", path: "/items", response: { status: 200 } }],
  dataModel: { items: { primaryKey: "id", fields: [{ name: "id", type: "string" }] } },
  checklist: ["Sketch architecture", "Estimate traffic"],
  sources: [{ title: "Documentation", url: "https://example.com/docs" }],
  ...extra
});

function assertFallback(container, pattern) {
  assert.match(container.textContent, pattern);
  assert.equal(isBusy(container), false);
  assert.ok(status(container).length > 0);
  assert.ok(tags(container, "a").some((link) => link.href === "#/"));
}

test("rejects invalid route IDs without fetching", async () => {
  for (const id of [
    "",
    null,
    undefined,
    42,
    "..",
    "../secret",
    "a/b",
    "a\\b",
    "UPPER",
    "a b",
    "a.json",
    "a?query",
    "a#hash",
    "%2e%2e",
    "case\n",
    "case\r",
    "<img>"
  ]) {
    let calls = 0;
    const { container } = setup();
    await openCase(container, id, {
      fetch: async () => {
        calls++;
      }
    }).ready;
    assert.equal(calls, 0, String(id));
    assertFallback(container, /invalid case/i);
    assert.doesNotMatch(container.textContent, /choose.*case study from the catalog/i);
  }
});

test("loads the actual case schema using a module-relative URL and renders every required section", async () => {
  const { container } = setup();
  const gate = deferred();
  const calls = [];
  let loaded;
  const view = openCase(container, "url-shortener", {
    fetch(url) {
      calls.push(String(url));
      return gate.promise;
    },
    onLoad(data) {
      loaded = data;
    }
  });
  assert.match(container.textContent, /loading/i);
  assert.equal(isBusy(container), true);
  assert.equal(status(container).length, 1);
  const announcement = status(container)[0];
  gate.resolve(response(caseData));
  await view.ready;
  assert.deepEqual(calls, [new URL("../cases/url-shortener.json", import.meta.url).href]);
  assert.equal(loaded, caseData);
  assert.ok(status(container).includes(announcement));
  assert.match(announcement.textContent, /case study loaded/i);
  const headings = tags(container, "h2").map((node) => node.textContent);
  assert.deepEqual(headings, ["Design a URL Shortener"]);
  const sections = tags(container, "h3").map((node) => node.textContent);
  for (const label of [
    "Scale targets",
    "Requirements",
    "API sketch",
    "Data model",
    "Design checklist",
    "Sources"
  ]) {
    assert.ok(sections.includes(label), label);
  }
  for (const label of [
    "link management",
    "Easy",
    "1,000,000",
    caseData.scaleTargets.notes,
    "Functional",
    "Non-functional",
    "Out of scope",
    ...caseData.requirements.functional,
    ...caseData.requirements.nonFunctional,
    ...caseData.requirements.outOfScope,
    "POST /links",
    "201",
    "GET /{code}",
    "302",
    "destination",
    "timestamp",
    "Primary key",
    "code",
    ...caseData.checklist,
    ...caseData.sources.map((source) => source.title)
  ]) {
    assert.ok(container.textContent.includes(label), label);
  }
  assert.equal(isBusy(container), false);
  assert.equal(tags(container, "input").length, caseData.checklist.length);
  assert.deepEqual(
    tags(container, "a")
      .filter((link) => link.href !== "#/")
      .map((link) => link.href),
    caseData.sources.map((source) => source.url)
  );
});

test("uses labelled native checkboxes and announces progress in both directions", async () => {
  const { container } = setup();
  const view = openCase(container, "sample", { fetch: async () => response(fixture()) });
  await view.ready;
  const boxes = tags(container, "input");
  const labels = tags(container, "label");
  const progress = status(container).find((node) => /completed/i.test(node.textContent));
  assert.equal(boxes.length, 2);
  assert.deepEqual(
    boxes.map((input) => input.type),
    ["checkbox", "checkbox"]
  );
  assert.ok(labels.every((label, index) => label.children.includes(boxes[index])));
  assert.match(labels[0].textContent, /Sketch architecture/);
  assert.match(progress.textContent, /0 of 2 completed/i);
  assert.equal(progress.attributes["aria-live"], "polite");
  boxes[0].change(true);
  assert.match(progress.textContent, /1 of 2 completed/i);
  boxes[1].change(true);
  assert.match(progress.textContent, /2 of 2 completed/i);
  boxes[0].change(false);
  assert.match(progress.textContent, /1 of 2 completed/i);
  view.unmount();
  assert.equal(container.textContent, "");
  assert.equal(boxes[1].listeners.size, 0);
  const revisit = openCase(container, "sample", { fetch: async () => response(fixture()) });
  await revisit.ready;
  assert.match(container.textContent, /0 of 2 completed/i);
  assert.ok(tags(container, "input").every((box) => !box.checked));
});

test("renders untrusted content as text and links only valid absolute HTTP(S) sources", async () => {
  const markup = "<img src=x onerror=alert(1)>";
  const data = fixture({
    title: markup,
    checklist: [markup],
    sources: [
      { title: markup, url: "https://example.com/" },
      { title: "HTTP source", url: "http://example.org/" },
      { title: "Script", url: "javascript:alert(1)" },
      { title: "Data", url: "data:text/html,evil" },
      { title: "Relative", url: "/relative" },
      { title: "File", url: "file:///etc/passwd" },
      { title: "FTP", url: "ftp://example.com/" },
      { title: "Invalid", url: "not a URL" },
      null
    ]
  });
  const { container } = setup();
  await openCase(container, "sample", { fetch: async () => response(data) }).ready;
  assert.match(container.textContent, /<img src=x/);
  assert.equal(tags(container, "img").length, 0);
  assert.deepEqual(
    tags(container, "a")
      .filter((link) => link.href !== "#/")
      .map((link) => link.href),
    ["https://example.com/", "http://example.org/"]
  );
  assert.ok(container.textContent.includes("Script"));
});

test("handles missing, malformed, and unavailable case files with an accessible catalog link", async () => {
  const failures = [
    [async () => response(null, 404), /not found|unavailable/i],
    [async () => response(null, 410), /not found|unavailable/i],
    [async () => response(null, 503), /could not load/i],
    [
      async () => {
        throw new Error("network");
      },
      /could not load/i
    ],
    [
      async () => ({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError("invalid JSON");
        }
      }),
      /could not load/i
    ],
    [async () => response(null), /could not load/i],
    [async () => response([]), /could not load/i],
    [async () => response({ id: "sample", title: "" }), /could not load/i],
    [async () => response({ id: "wrong", title: "Wrong case" }), /could not load/i]
  ];
  for (const [fetch, pattern] of failures) {
    const { container } = setup();
    await openCase(container, "sample", { fetch }).ready;
    assertFallback(container, pattern);
  }
});

test("handles omitted or malformed optional sections without crashing or creating bogus controls", async () => {
  const { container } = setup();
  const data = {
    id: "sample",
    title: "Minimal case",
    scaleTargets: null,
    requirements: { functional: [null, 2, "Valid requirement"], nonFunctional: "wrong" },
    apiSketch: [null, false],
    dataModel: null,
    checklist: [null, "", 5],
    sources: null
  };
  await openCase(container, "sample", { fetch: async () => response(data) }).ready;
  assert.match(container.textContent, /Minimal case/);
  assert.match(container.textContent, /Valid requirement/);
  assert.match(container.textContent, /No checklist items/i);
  assert.equal(tags(container, "input").length, 0);
  assert.equal(isBusy(container), false);
});

test("unmounting a pending request cannot overwrite a newer view or its loading state", async () => {
  const { container } = setup();
  const old = deferred();
  const current = deferred();
  let staleLoads = 0;
  const first = openCase(container, "sample", {
    fetch: () => old.promise,
    onLoad: () => staleLoads++
  });
  first.unmount();
  first.unmount();
  const second = openCase(container, "second", { fetch: () => current.promise });
  old.resolve(response(fixture()));
  await first.ready;
  assert.equal(staleLoads, 0);
  assert.match(container.textContent, /loading/i);
  assert.equal(isBusy(container), true);
  current.resolve(response(fixture({ id: "second", title: "Second case" })));
  await second.ready;
  assert.match(container.textContent, /Second case/);
  assert.equal(isBusy(container), false);
});

test("unmounting while JSON is being decoded prevents stale success and error rendering", async () => {
  const { container } = setup();
  const gate = deferred();
  const entered = deferred();
  let loaded = false;
  const view = openCase(container, "sample", {
    fetch: async () => ({
      ok: true,
      status: 200,
      json() {
        entered.resolve();
        return gate.promise;
      }
    }),
    onLoad() {
      loaded = true;
    }
  });
  await entered.promise;
  view.unmount();
  gate.resolve(fixture());
  await view.ready;
  assert.equal(loaded, false);
  assert.equal(container.textContent, "");
  assert.equal(isBusy(container), false);
});

test("main router opens a case and does not mount stale content after navigation", async (t) => {
  const doc = fakeDocument();
  const app = doc.createElement("main");
  const listeners = new Map();
  const browser = {
    location: { hash: "#/cases/sample" },
    addEventListener(name, listener) {
      listeners.set(name, listener);
    },
    removeEventListener(name) {
      listeners.delete(name);
    }
  };
  doc.getElementById = (id) => (id === "app" ? app : null);
  doc.querySelector = () => null;
  const old = deferred();
  const previous = {
    document: globalThis.document,
    window: globalThis.window,
    fetch: globalThis.fetch
  };
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  });
  globalThis.document = doc;
  globalThis.window = browser;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/cases/sample.json")) return old.promise;
    assert.ok(String(url).endsWith("/cases/second.json"), String(url));
    return response(fixture({ id: "second", title: "Second case" }));
  };
  await import("../src/main.js?case-view-integration");
  assert.match(app.textContent, /loading/i);
  const navigate = (hash) => {
    browser.location.hash = hash;
    listeners.get("hashchange")();
  };
  navigate("#/cases/second");
  for (let i = 0; i < 100 && !app.textContent.includes("Second case"); i++) await delay(5);
  assert.match(app.textContent, /Second case/);
  assert.equal(doc.title, "Second case · Case · NodeFlow");
  assert.equal(app.focused, true);
  old.resolve(response(fixture()));
  await delay(10);
  assert.doesNotMatch(app.textContent, /Sample case/);
  navigate("#/canvas");
  assert.match(app.textContent, /architecture canvas/);
  assert.equal(doc.title, "Canvas · NodeFlow");
});

test("keeps a live announcement outside the busy content across asynchronous failures", async () => {
  const { container } = setup();
  const gate = deferred();
  const view = openCase(container, "sample", { fetch: () => gate.promise });
  const announcement = status(container)[0];
  assert.equal(announcement.attributes["aria-live"], "polite");
  assert.equal(container.attributes["aria-busy"], undefined);
  const busyContent = findAll(container, (node) => node.attributes["aria-busy"] === "true");
  assert.equal(busyContent.length, 1);
  assert.ok(!findAll(busyContent[0], (node) => node === announcement).length);
  assert.match(announcement.textContent, /loading/i);
  gate.resolve(response(null, 404));
  await view.ready;
  assert.ok(status(container).includes(announcement));
  assert.match(announcement.textContent, /not found/i);
  assert.equal(busyContent[0].attributes["aria-busy"], "false");
  assert.ok(tags(container, "a").some((link) => link.href === "#/"));
});

test("preserves structured scale targets and composite data model primary keys", async () => {
  const { container } = setup();
  const data = fixture({
    scaleTargets: {
      peakTraffic: { readsPerSecond: 5000, writesPerSecond: 100 },
      regions: ["us-east", "eu-west"]
    },
    dataModel: {
      events: {
        primaryKey: ["tenantId", "eventId"],
        fields: [{ name: "tenantId", type: "string" }]
      }
    }
  });
  await openCase(container, "sample", { fetch: async () => response(data) }).ready;
  assert.match(container.textContent, /readsPerSecond/);
  assert.match(container.textContent, /5000/);
  assert.match(container.textContent, /us-east/);
  assert.match(container.textContent, /eu-west/);
  assert.match(container.textContent, /Primary key: tenantId, eventId/);
});

test("applies the existing difficulty badge theme for medium and hard case studies", async () => {
  for (const difficulty of ["Medium", "Hard"]) {
    const { container } = setup();
    await openCase(container, "sample", {
      fetch: async () => response(fixture({ difficulty }))
    }).ready;
    const badge = findAll(container, (node) =>
      node.className.includes("catalog-badge-difficulty")
    )[0];
    assert.equal(badge.textContent, difficulty);
    assert.equal(badge.attributes["data-difficulty"], difficulty.toLowerCase());
  }
});
