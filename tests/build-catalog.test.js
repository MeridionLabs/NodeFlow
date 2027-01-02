import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildCatalog } from "../scripts/build-catalog.js";

function createTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "nodeflow-build-catalog-"));
}

function writeFile(baseDir, relativePath, content) {
  const fullPath = path.join(baseDir, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, "utf8");
}

function seedFixture(rootDir) {
  writeFile(
    rootDir,
    "src/labs/zeta-lab/meta.json",
    JSON.stringify({
      summary: "Zeta summary",
      id: "zeta-lab",
      title: "Zeta Lab",
      category: "sharding",
      difficulty: "hard",
      estimatedMinutes: 25
    })
  );
  writeFile(
    rootDir,
    "src/labs/alpha-lab/meta.json",
    JSON.stringify({
      id: "alpha-lab",
      title: "Alpha Lab",
      category: "caching",
      difficulty: "easy",
      estimatedMinutes: 10,
      summary: "Alpha summary"
    })
  );
  // Folder without meta.json should be ignored cleanly.
  fs.mkdirSync(path.join(rootDir, "src/labs/empty-lab"), { recursive: true });

  writeFile(
    rootDir,
    "src/sim/components/zeta-node.js",
    `export const meta = {
  title: "Zeta Node",
  id: "zeta-node",
  category: "routing",
  params: { retries: 3, timeoutMs: 50 }
};
`
  );
  writeFile(
    rootDir,
    "src/sim/components/alpha-node.js",
    `export const meta = {
  id: "alpha-node",
  title: "Alpha Node",
  category: "caching",
  params: { capacity: 100 }
};
`
  );

  writeFile(
    rootDir,
    "cases/url-shortener.json",
    JSON.stringify({
      id: "url-shortener",
      title: "URL Shortener",
      domain: "web",
      difficulty: "easy"
    })
  );
  writeFile(
    rootDir,
    "cases/chat-app.json",
    JSON.stringify({
      id: "chat-app",
      title: "Chat Application",
      domain: "messaging",
      difficulty: "medium"
    })
  );

  writeFile(
    rootDir,
    "data/tradeoffs/zeta-vs-alpha.json",
    JSON.stringify({
      id: "zeta-vs-alpha",
      title: "Zeta vs Alpha",
      summary: "Comparison summary.",
      options: {
        zeta: { pros: ["p"], cons: ["c"], whenToUse: ["w"] },
        alpha: { pros: ["p"], cons: ["c"], whenToUse: ["w"] }
      },
      sources: [{ title: "Ref", url: "https://example.com" }]
    })
  );
  writeFile(
    rootDir,
    "data/tradeoffs/a-vs-b.json",
    JSON.stringify({
      id: "a-vs-b",
      title: "A vs B",
      options: {
        b: { pros: ["p"], cons: ["c"], whenToUse: ["w"] },
        a: { pros: ["p"], cons: ["c"], whenToUse: ["w"] }
      },
      sources: []
    })
  );
}

test("discovers all four content types, writes valid structures, and sorts deterministically", async () => {
  const tempDir = createTempDir();
  try {
    seedFixture(tempDir);
    const result = await buildCatalog({ rootDir: tempDir });

    assert.deepEqual(result.counts, { labs: 2, components: 2, cases: 2, tradeoffs: 2 });
    assert.deepEqual(result.files, [
      "labs.json",
      "components.json",
      "cases.json",
      "tradeoffs.json",
      "catalog.json"
    ]);

    const readOut = (name) =>
      JSON.parse(fs.readFileSync(path.join(tempDir, "generated", name), "utf8"));
    const labs = readOut("labs.json");
    const components = readOut("components.json");
    const cases = readOut("cases.json");
    const tradeoffs = readOut("tradeoffs.json");
    const catalog = readOut("catalog.json");

    assert.deepEqual(
      labs.map((entry) => entry.id),
      ["alpha-lab", "zeta-lab"]
    );
    assert.equal(labs[0].path, "src/labs/alpha-lab/meta.json");

    assert.deepEqual(
      components.map((entry) => entry.id),
      ["alpha-node", "zeta-node"]
    );
    assert.equal(components[0].path, "src/sim/components/alpha-node.js");
    assert.deepEqual(components[1].params, { retries: 3, timeoutMs: 50 });

    assert.deepEqual(
      cases.map((entry) => entry.id),
      ["chat-app", "url-shortener"]
    );
    assert.equal(cases[0].domain, "messaging");
    assert.equal(cases[0].path, "cases/chat-app.json");

    assert.deepEqual(
      tradeoffs.map((entry) => entry.id),
      ["a-vs-b", "zeta-vs-alpha"]
    );
    assert.deepEqual(tradeoffs[0].options, ["a", "b"]);
    assert.equal(tradeoffs[1].sourceCount, 1);
    assert.deepEqual(tradeoffs[1].options, ["alpha", "zeta"]);

    assert.deepEqual(catalog, { cases, components, labs, tradeoffs });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(tempDir), false);
  }
});

test("produces byte-for-byte identical output with sorted keys across repeated builds", async () => {
  const tempDir = createTempDir();
  try {
    seedFixture(tempDir);
    const out1 = path.join(tempDir, "out-1");
    const out2 = path.join(tempDir, "out-2");

    await buildCatalog({ rootDir: tempDir, outDir: out1 });
    await buildCatalog({ rootDir: tempDir, outDir: out2 });

    for (const file of [
      "labs.json",
      "components.json",
      "cases.json",
      "tradeoffs.json",
      "catalog.json"
    ]) {
      const content1 = fs.readFileSync(path.join(out1, file), "utf8");
      const content2 = fs.readFileSync(path.join(out2, file), "utf8");
      assert.equal(content1, content2, `Expected identical output for ${file}`);
      assert.equal(content1.endsWith("\n"), true);
    }

    const labsRaw = fs.readFileSync(path.join(out1, "labs.json"), "utf8");
    const parsedLabs = JSON.parse(labsRaw);
    assert.deepEqual(
      Object.keys(parsedLabs[1]),
      Object.keys(parsedLabs[1]).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(tempDir), false);
  }
});

test("handles missing and empty directories cleanly", async () => {
  const tempDir = createTempDir();
  try {
    // Missing directories entirely.
    const missingResult = await buildCatalog({ rootDir: tempDir });
    assert.deepEqual(missingResult.counts, { labs: 0, components: 0, cases: 0, tradeoffs: 0 });
    assert.deepEqual(missingResult.catalog, {
      cases: [],
      components: [],
      labs: [],
      tradeoffs: []
    });

    // Empty directories present.
    for (const dir of ["src/labs", "src/sim/components", "cases", "data/tradeoffs"]) {
      fs.mkdirSync(path.join(tempDir, dir), { recursive: true });
    }
    const emptyResult = await buildCatalog({ rootDir: tempDir });
    assert.deepEqual(emptyResult.counts, { labs: 0, components: 0, cases: 0, tradeoffs: 0 });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(tempDir), false);
  }
});

test("rejects invalid JSON input without silently generating partial output", async () => {
  const tempDir = createTempDir();
  try {
    writeFile(tempDir, "cases/broken.json", "{ not valid json");
    await assert.rejects(
      () => buildCatalog({ rootDir: tempDir }),
      /cases\/broken\.json: invalid JSON/
    );
    assert.equal(fs.existsSync(path.join(tempDir, "generated")), false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(tempDir), false);
  }
});

test("rejects duplicate IDs and missing component meta exports", async () => {
  const tempDir = createTempDir();
  try {
    writeFile(tempDir, "cases/first.json", JSON.stringify({ id: "same-id", title: "First Case" }));
    writeFile(
      tempDir,
      "cases/second.json",
      JSON.stringify({ id: "same-id", title: "Second Case" })
    );
    await assert.rejects(() => buildCatalog({ rootDir: tempDir }), /Duplicate case ID "same-id"/);

    fs.rmSync(path.join(tempDir, "cases"), { recursive: true, force: true });
    writeFile(tempDir, "src/sim/components/bad.js", "export const notMeta = {};\n");
    await assert.rejects(
      () => buildCatalog({ rootDir: tempDir }),
      /src\/sim\/components\/bad\.js: expected a JSON object/
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(tempDir), false);
  }
});
