import test from "node:test";
import assert from "node:assert/strict";
import { createTradeoffCard, safeHttpUrl } from "../src/ui/tradeoff-card.js";

// Minimal fake DOM: enough to inspect tags, attributes, text and children.
function fakeDocument() {
  return {
    createElement(name) {
      return {
        name,
        attrs: {},
        children: [],
        textContent: "",
        setAttribute(key, value) {
          this.attrs[key] = String(value);
        },
        append(...nodes) {
          this.children.push(...nodes);
        }
      };
    }
  };
}

function render(data) {
  return createTradeoffCard(data, { document: fakeDocument() });
}

function findAll(node, name, found = []) {
  if (node.name === name) found.push(node);
  for (const child of node.children) findAll(child, name, found);
  return found;
}

function textOf(node) {
  return [node.textContent, ...node.children.map(textOf)].join(" ");
}

const twoOptions = {
  id: "sql-vs-nosql",
  title: "SQL vs NoSQL",
  summary: "Relational versus flexible data models.",
  options: {
    sql: {
      pros: ["ACID transactions"],
      cons: ["Sharding is complex"],
      whenToUse: ["Strict multi-record integrity"]
    },
    nosql: {
      pros: ["Horizontal scaling"],
      cons: ["Weaker joins"],
      whenToUse: ["Rapidly evolving schemas"]
    }
  },
  sources: [{ title: "PostgreSQL docs", url: "https://www.postgresql.org/docs/" }]
};

const threeOptions = {
  id: "cache-write-policies",
  title: "Write-Through vs Write-Back vs Write-Around",
  summary: "Cache write strategies.",
  options: {
    "write-through": { pros: ["Durable"], cons: ["Slower writes"], whenToUse: ["Read-heavy"] },
    "write-back": { pros: ["Fast writes"], cons: ["Data loss risk"], whenToUse: ["Write-heavy"] },
    "write-around": {
      pros: ["Avoids cache churn"],
      cons: ["Cold reads"],
      whenToUse: ["Bulk writes"]
    }
  },
  sources: []
};

test("renders one article per option for 2-option and 3-option shapes", () => {
  const two = render(twoOptions);
  assert.equal(two.name, "section");
  assert.equal(findAll(two, "article").length, 2);
  assert.match(textOf(two), /SQL vs NoSQL/);
  assert.match(textOf(two), /ACID transactions/);
  assert.match(textOf(two), /Rapidly evolving schemas/);

  const three = render(threeOptions);
  const articles = findAll(three, "article");
  assert.equal(articles.length, 3);
  const headings = findAll(three, "h3").map((node) => node.textContent);
  assert.ok(headings.includes("write-around"));
  assert.match(textOf(three), /Data loss risk/);
});

test("renders pros, cons and whenToUse as lists and skips missing ones", () => {
  const card = render({
    id: "partial",
    title: "Partial",
    options: { only: { pros: ["Fast"], cons: "not an array" } }
  });
  const lists = findAll(card, "ul");
  assert.equal(lists.length, 1);
  assert.deepEqual(
    findAll(lists[0], "li").map((node) => node.textContent),
    ["Fast"]
  );
});

test("missing optional fields do not throw", () => {
  assert.doesNotThrow(() => render({}));
  assert.doesNotThrow(() => render(undefined));
  const bare = render({ id: "bare", title: "Bare", options: null, sources: null });
  assert.equal(findAll(bare, "article").length, 0);
  assert.equal(findAll(bare, "footer").length, 0);
});

test("untrusted strings are set as text, never parsed as markup", () => {
  const payload = "<img src=x onerror=alert(1)>";
  const card = render({
    id: "xss",
    title: payload,
    summary: payload,
    options: { a: { pros: [payload] } }
  });
  assert.equal(findAll(card, "img").length, 0);
  assert.ok(findAll(card, "h2").some((node) => node.textContent === payload));
});

test("only http and https sources become links", () => {
  const card = render({
    id: "links",
    title: "Links",
    options: {},
    sources: [
      { title: "Good", url: "https://example.com/a" },
      { title: "Plain", url: "http://example.com/b" },
      { title: "Script", url: "javascript:alert(1)" },
      { title: "Data", url: "data:text/html,<script>alert(1)</script>" },
      { title: "Relative", url: "/local" },
      { title: "Missing" }
    ]
  });
  const anchors = findAll(card, "a");
  assert.deepEqual(
    anchors.map((node) => node.attrs.href),
    ["https://example.com/a", "http://example.com/b"]
  );
  assert.equal(anchors[0].attrs.rel, "noopener noreferrer");
});

test("safeHttpUrl rejects unsafe or malformed values", () => {
  assert.equal(safeHttpUrl("https://example.com"), "https://example.com/");
  assert.equal(safeHttpUrl("javascript:alert(1)"), null);
  assert.equal(safeHttpUrl("not a url"), null);
  assert.equal(safeHttpUrl(42), null);
});
