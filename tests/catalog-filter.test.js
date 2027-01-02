import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeCategory,
  formatCategoryLabel,
  getCategories,
  filterCatalog,
  catalogItemNode,
  emptyStateNode
} from "../src/main.js";
import { parseRoute } from "../src/router.js";

function withMockDocument(fn) {
  const previousDocument = globalThis.document;
  const createElement = (tag) => {
    const node = {
      tagName: tag.toUpperCase(),
      className: "",
      textContent: "",
      href: "",
      dataset: {},
      attributes: {},
      childNodes: [],
      append(...children) {
        this.childNodes.push(...children);
      },
      setAttribute(name, value) {
        this.attributes[name] = value;
      }
    };
    return node;
  };
  globalThis.document = { createElement };
  try {
    return fn();
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
}

const sampleCatalog = [
  {
    id: "rate-limiter-token-bucket",
    title: "Token Bucket Rate Limiter",
    category: "rate-limiting",
    status: "coming soon"
  },
  {
    id: "cache-lru",
    title: "LRU Cache Eviction",
    category: "  Caching  ",
    difficulty: "EASY",
    status: "ready"
  },
  {
    id: "consistent-hashing",
    title: "Consistent Hashing Ring",
    category: "Rate_Limiting",
    difficulty: "very-hard",
    status: "coming soon"
  }
];

test("normalizeCategory handles casing, separators, whitespace, and invalid values", () => {
  assert.equal(normalizeCategory("rate-limiting"), "rate-limiting");
  assert.equal(normalizeCategory("  Rate_Limiting  "), "rate-limiting");
  assert.equal(normalizeCategory("RATE   LIMITING"), "rate-limiting");
  assert.equal(normalizeCategory("---"), "");
  assert.equal(normalizeCategory("   "), "");
  assert.equal(normalizeCategory(""), "");
  assert.equal(normalizeCategory(null), "");
  assert.equal(normalizeCategory(undefined), "");
  assert.equal(normalizeCategory(123), "");
});

test("formatCategoryLabel produces consistent title case and rejects non-strings", () => {
  assert.equal(formatCategoryLabel("rate-limiting"), "Rate Limiting");
  assert.equal(formatCategoryLabel("RATE_LIMITING"), "Rate Limiting");
  assert.equal(formatCategoryLabel("  cache   eviction "), "Cache Eviction");
  assert.equal(formatCategoryLabel("EASY"), "Easy");
  assert.equal(formatCategoryLabel("very-hard"), "Very Hard");
  assert.equal(formatCategoryLabel(null), "");
  assert.equal(formatCategoryLabel(42), "");
});

test("getCategories deduplicates inconsistent casing/whitespace and ignores invalid entries", () => {
  const items = [
    ...sampleCatalog,
    { id: "dup", title: "Dup", category: "RATE   LIMITING", status: "ready" },
    { id: "empty-cat", title: "No Cat", category: "   ", status: "ready" },
    { id: "null-cat", title: "Null Cat", category: null, status: "ready" },
    { id: "punct-cat", title: "Punct Cat", category: "---", status: "ready" },
    null,
    "invalid"
  ];
  assert.deepEqual(getCategories(items), ["caching", "rate-limiting"]);
  assert.deepEqual(getCategories(null), []);
});

test("filterCatalog handles case-insensitive search, empty input, category, and combined filters", () => {
  assert.equal(filterCatalog(sampleCatalog, "", "").length, 3);
  assert.equal(filterCatalog(sampleCatalog, "   ", "").length, 3);
  assert.deepEqual(
    filterCatalog(sampleCatalog, "token", "").map((item) => item.id),
    ["rate-limiter-token-bucket"]
  );
  assert.deepEqual(
    filterCatalog(sampleCatalog, "RING", "").map((item) => item.id),
    ["consistent-hashing"]
  );
  assert.deepEqual(
    filterCatalog(sampleCatalog, "", "rate-limiting").map((item) => item.id),
    ["rate-limiter-token-bucket", "consistent-hashing"]
  );
  assert.deepEqual(
    filterCatalog(sampleCatalog, "hashing", "RATE_LIMITING").map((item) => item.id),
    ["consistent-hashing"]
  );
  assert.deepEqual(filterCatalog(sampleCatalog, "lru", "rate-limiting"), []);
  assert.deepEqual(
    filterCatalog([...sampleCatalog, null], "cache", "caching").map((i) => i.id),
    ["cache-lru"]
  );
  assert.deepEqual(filterCatalog(null, "cache", ""), []);
});

test("catalogItemNode preserves SPA lab links, formats difficulty, and omits missing difficulty", () => {
  withMockDocument(() => {
    const withoutDiff = catalogItemNode(sampleCatalog[0]);
    const link = withoutDiff.childNodes[0];
    assert.equal(link.href, "#/labs/rate-limiter-token-bucket");
    assert.deepEqual(parseRoute(link.href), {
      name: "lab",
      params: { id: "rate-limiter-token-bucket" }
    });
    const metaWithoutDiff = withoutDiff.childNodes[1];
    assert.equal(metaWithoutDiff.childNodes.length, 1);
    assert.equal(metaWithoutDiff.childNodes[0].textContent, "coming soon");

    const withDiff = catalogItemNode(sampleCatalog[1]);
    const diffBadge = withDiff.childNodes[1].childNodes[0];
    assert.equal(diffBadge.textContent, "Easy");
    assert.equal(diffBadge.dataset.difficulty, "easy");

    const withPunctDiff = catalogItemNode({
      id: "punct",
      title: "Punct",
      difficulty: "---",
      status: "ready"
    });
    assert.equal(withPunctDiff.childNodes[1].childNodes.length, 1);
    assert.equal(withPunctDiff.childNodes[1].childNodes[0].textContent, "ready");
  });
});

test("emptyStateNode renders accurate accessible messages for every filter combination", () => {
  withMockDocument(() => {
    const none = emptyStateNode("", "");
    assert.equal(none.textContent, "No catalog items are available right now.");
    assert.equal(none.attributes.role, "status");
    assert.equal(none.attributes["aria-live"], "polite");

    assert.equal(emptyStateNode("  redis  ", "").textContent, 'No catalog items match "redis".');
    assert.equal(
      emptyStateNode("", "rate-limiting").textContent,
      "No catalog items found in Rate Limiting."
    );
    assert.equal(
      emptyStateNode("redis", "RATE_LIMITING").textContent,
      'No catalog items match "redis" in Rate Limiting.'
    );
    assert.equal(
      emptyStateNode("", "---").textContent,
      "No catalog items are available right now."
    );
    assert.equal(emptyStateNode("", 123).textContent, "No catalog items are available right now.");
  });
});
