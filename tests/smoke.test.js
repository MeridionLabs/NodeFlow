import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

test("data/catalog.json parses and every entry has id, title, and status", () => {
  const catalogPath = path.join(root, "data", "catalog.json");
  const raw = fs.readFileSync(catalogPath, "utf8");
  const items = JSON.parse(raw);

  assert.ok(Array.isArray(items), "catalog.json must be a JSON array");
  assert.ok(items.length >= 1, "catalog.json must contain at least one entry");

  for (const item of items) {
    assert.equal(typeof item.id, "string", "catalog item id must be a string");
    assert.ok(item.id.length > 0, "catalog item id must be non-empty");
    assert.equal(typeof item.title, "string", "catalog item title must be a string");
    assert.ok(item.title.length > 0, "catalog item title must be non-empty");
    assert.equal(typeof item.status, "string", "catalog item status must be a string");
    assert.ok(item.status.trim().length > 0, "catalog item status must be non-empty");
  }
});

test("starter folders include README.md guides", () => {
  const expectedFolders = [
    "src/sim",
    "src/sim/components",
    "src/labs",
    "src/canvas",
    "src/ui",
    "cases",
    "calculators"
  ];

  for (const folder of expectedFolders) {
    const readmePath = path.join(root, folder, "README.md");
    assert.ok(fs.existsSync(readmePath), `Missing README.md in ${folder}`);
  }
});
