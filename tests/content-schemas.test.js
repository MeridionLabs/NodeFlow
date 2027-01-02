import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import Ajv from "ajv";

const require = createRequire(import.meta.url);
const ajv = new Ajv();
const validateCase = ajv.compile(require("../schemas/case-study.schema.json"));
const validateCatalog = ajv.compile(require("../schemas/catalog.schema.json"));
const example = require("../cases/url-shortener.json");
const entry = { id: "cache-lru", title: "LRU Cache", category: "caching", status: "coming soon" };

test("the URL shortener case works with and without optional grading and topology data", () => {
  assert.ok(validateCase(example), ajv.errorsText(validateCase.errors));
  assert.ok(
    validateCase({
      ...example,
      graderRules: [{ id: "has-cache" }],
      starterTopology: { nodes: [{ id: "cache" }], edges: [] }
    }),
    ajv.errorsText(validateCase.errors)
  );
});

test("case studies require all nine core fields", () => {
  for (const key of [
    "id",
    "title",
    "domain",
    "difficulty",
    "scaleTargets",
    "requirements",
    "apiSketch",
    "dataModel",
    "checklist"
  ]) {
    const copy = { ...example };
    delete copy[key];
    assert.equal(validateCase(copy), false, key);
  }
});

test("case studies reject malformed fields and nested values", () => {
  for (const [key, value] of [
    ["id", "Bad ID"],
    ["title", "  "],
    ["domain", null],
    ["difficulty", 2],
    ["scaleTargets", []],
    ["requirements", { functional: ["Read"], nonFunctional: [false] }],
    ["apiSketch", [{ method: "GET" }]],
    ["dataModel", "links"],
    ["checklist", [" "]],
    ["graderRules", [false]],
    ["starterTopology", { nodes: [], edges: "none" }]
  ]) {
    assert.equal(validateCase({ ...example, [key]: value }), false, key);
  }
});

test("catalog validation checks every entry and allows extra metadata", () => {
  assert.ok(validateCatalog([{ ...entry, difficulty: "Easy" }]));
  assert.equal(validateCatalog(entry), false);
  assert.equal(validateCatalog([null]), false);
  assert.equal(validateCatalog([{ ...entry, id: "Cache_LRU" }]), false);
  for (const key of Object.keys(entry)) {
    const copy = { ...entry };
    delete copy[key];
    assert.equal(validateCatalog([entry, copy]), false, key);
    for (const value of [null, " ", 42]) {
      assert.equal(validateCatalog([{ ...entry, [key]: value }]), false, key);
    }
  }
});
