import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

/**
 * Validates that catalog data is a non-empty array of items with required string fields.
 * @param {unknown} items
 */
function validateCatalog(items) {
  assert.ok(Array.isArray(items), "catalog.json must be a JSON array");
  assert.ok(items.length >= 1, "catalog.json must contain at least one entry");

  for (const item of items) {
    assert.ok(
      item && typeof item === "object" && !Array.isArray(item),
      "catalog item must be an object"
    );
    for (const field of ["id", "title", "status"]) {
      assert.equal(typeof item[field], "string", `catalog item ${field} must be a string`);
      assert.ok(item[field].trim().length > 0, `catalog item ${field} must be non-empty`);
    }
  }
}

test("data/catalog.json parses and every entry has id, title, and status", () => {
  const catalogPath = path.join(root, "data", "catalog.json");
  const raw = fs.readFileSync(catalogPath, "utf8");
  const items = JSON.parse(raw);

  validateCatalog(items);
});

test("validateCatalog rejects missing, non-string, or empty status", () => {
  const invalidStatuses = [undefined, null, 123, "", "   "];
  for (const status of invalidStatuses) {
    const entry =
      status === undefined
        ? { id: "rate-limiter", title: "Rate Limiter" }
        : { id: "rate-limiter", title: "Rate Limiter", status };
    assert.throws(() => validateCatalog([entry]), /catalog item status must be/);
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
