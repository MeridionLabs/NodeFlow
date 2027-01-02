import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createTradeoffCard } from "../src/ui/tradeoff-card.js";

// No innerHTML here, so a card that used it would lose its content and fail.
class FakeElement {
  constructor(name) {
    this.name = name;
    this.className = "";
    this.attrs = {};
    this.children = [];
  }
  set textContent(value) {
    this.children = [String(value)];
  }
  get textContent() {
    return this.children
      .map((child) => (typeof child === "string" ? child : child.textContent))
      .join("");
  }
  setAttribute(key, value) {
    this.attrs[key] = String(value);
  }
  append(...children) {
    this.children.push(...children);
  }
  all(match) {
    return this.children
      .filter((child) => typeof child !== "string")
      .flatMap((child) => [...(match(child) ? [child] : []), ...child.all(match)]);
  }
  tags(name) {
    return this.all((node) => node.name === name);
  }
  classed(name) {
    return this.all((node) => node.className.split(" ").includes(name));
  }
}

const doc = { createElement: (name) => new FakeElement(name) };
const render = (data, options) => createTradeoffCard(data, { document: doc, ...options });
const texts = (nodes) => nodes.map((node) => node.textContent);

function load(id) {
  return JSON.parse(readFileSync(new URL(`../data/tradeoffs/${id}.json`, import.meta.url), "utf8"));
}

function checkCard(data, labels) {
  const card = render(data);
  assert.equal(card.name, "article");
  assert.equal(card.attrs["aria-label"], data.title);
  assert.deepEqual(texts(card.tags("h2")), [data.title]);
  assert.equal(card.classed("tradeoff-card-summary")[0].textContent, data.summary);

  const columns = card.classed("tradeoff-option");
  assert.deepEqual(texts(columns.map((column) => column.tags("h3")[0])), labels);
  Object.values(data.options).forEach((option, i) => {
    assert.deepEqual(texts(columns[i].tags("h4")), ["Pros", "Cons", "When to use"]);
    for (const field of ["pros", "cons", "whenToUse"]) {
      const [list] = columns[i].classed(`tradeoff-option-${field}`);
      assert.deepEqual(texts(list.tags("li")), option[field]);
    }
  });

  const links = card.classed("tradeoff-card-sources")[0].tags("a");
  assert.deepEqual(
    texts(links),
    data.sources.map((source) => source.title)
  );
  assert.deepEqual(
    links.map((link) => link.attrs.href),
    data.sources.map((source) => new URL(source.url).href)
  );
}

test("renders a card with two options", () => {
  checkCard(load("sql-vs-nosql"), ["SQL", "NoSQL"]);
});

test("renders a card with three options", () => {
  checkCard(load("cache-write-policies"), ["Write-Through", "Write-Back", "Write-Around"]);
});

test("renders every trade-off file in the repository", () => {
  const files = readdirSync(new URL("../data/tradeoffs/", import.meta.url));
  for (const file of files.filter((name) => name.endsWith(".json"))) {
    const data = load(file.slice(0, -".json".length));
    const card = render(data);
    assert.equal(card.classed("tradeoff-option").length, Object.keys(data.options).length, file);
    assert.equal(card.tags("a").length, data.sources.length, file);
  }
});

test("names options after the title, or after their key", () => {
  const label = (title, key) =>
    texts(render({ title, options: { [key]: {} } }).classed("tradeoff-option-title"))[0];
  assert.equal(label("Consistent Hashing vs Modulo Hashing", "moduloHashing"), "Modulo Hashing");
  assert.equal(label("Sync vs Async", "async_message_queue"), "Async message queue");
  assert.equal(label("Other title", "leaderElection"), "Leader election");
  assert.equal(label(undefined, "write-back"), "Write back");
});

test("links only http and https sources", () => {
  const unsafe = [
    "javascript:alert(1)",
    " JaVaScRiPt:alert(1)",
    "java\nscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "//example.com/page",
    "/relative",
    "",
    undefined,
    42
  ];
  const card = render({ sources: unsafe.map((url, i) => ({ title: `Source ${i}`, url })) });
  assert.equal(card.tags("a").length, 0);
  // The credit stays visible as plain text.
  assert.equal(card.tags("li").length, unsafe.length);

  const safe = render({
    sources: [{ title: "Docs", url: "http://example.com/a" }, { url: "https://example.com/b" }]
  }).tags("a");
  assert.deepEqual(
    safe.map((link) => [link.textContent, link.attrs.href, link.attrs.rel]),
    [
      ["Docs", "http://example.com/a", "noopener noreferrer"],
      ["https://example.com/b", "https://example.com/b", "noopener noreferrer"]
    ]
  );
});

test("leaves out missing and malformed fields", () => {
  for (const data of [
    undefined,
    null,
    {},
    { title: 5, summary: {}, options: null, sources: "none" },
    { options: [], sources: [null, {}, "x"] }
  ]) {
    const card = render(data);
    assert.deepEqual(texts(card.children), ["Trade-off comparison"]);
  }

  const card = render({
    options: { a: null, b: { pros: "fast", cons: [], whenToUse: [" Often ", null, ""] } }
  });
  const [first, second] = card.classed("tradeoff-option");
  assert.deepEqual(texts(first.children), ["A"]);
  assert.deepEqual(texts(second.children), ["B", "When to use", "Often"]);
});

test("shows markup in the data as plain text", () => {
  const html = '<img src=x onerror="alert(1)">';
  const card = render({
    title: html,
    summary: html,
    options: { a: { pros: [html] } },
    sources: [{ title: html, url: "https://example.com/" }]
  });
  assert.equal(card.tags("img").length, 0);
  assert.equal(card.tags("h2")[0].textContent, html);
  assert.equal(card.tags("li")[0].textContent, html);
  assert.equal(card.tags("a")[0].textContent, html);
});

test("fits into the heading structure of the page", () => {
  const data = { options: { a: { pros: ["Fast"] } } };
  const headings = (headingLevel) =>
    render(data, { headingLevel })
      .all((node) => /^h\d$/.test(node.name))
      .map((node) => node.name);
  assert.deepEqual(headings(undefined), ["h2", "h3", "h4"]);
  assert.deepEqual(headings(3), ["h3", "h4", "h5"]);
  assert.deepEqual(headings(9), ["h4", "h5", "h6"]);
  assert.deepEqual(headings("x"), ["h2", "h3", "h4"]);
});
