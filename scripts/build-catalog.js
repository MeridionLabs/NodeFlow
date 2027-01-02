import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_OUT_DIR = "generated";

function compareStrings(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function compareEntries(a, b) {
  return compareStrings(a.id, b.id) || compareStrings(a.path, b.path);
}

function canonicalize(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === "object") {
    const sorted = {};
    for (const key of Object.keys(value).sort(compareStrings)) {
      sorted[key] = canonicalize(value[key]);
    }
    return sorted;
  }
  return value;
}

function formatJson(value) {
  return `${JSON.stringify(canonicalize(value), null, 2)}\n`;
}

function assertPlainObject(value, file) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${file}: expected a JSON object.`);
  }
}

function assertNonEmptyString(value, field, file) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${file}: missing or invalid required string field "${field}".`);
  }
}

function assertUniqueIds(entries, label) {
  const seen = new Map();
  for (const entry of entries) {
    if (seen.has(entry.id)) {
      throw new Error(
        `Duplicate ${label} ID "${entry.id}" found in "${seen.get(entry.id)}" and "${entry.path}".`
      );
    }
    seen.set(entry.id, entry.path);
  }
}

function readJsonFile(rootDir, relativePath) {
  const fullPath = path.join(rootDir, relativePath);
  let raw;
  try {
    raw = fs.readFileSync(fullPath, "utf8");
  } catch (error) {
    throw new Error(`${relativePath}: failed to read file (${error.message}).`);
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`${relativePath}: invalid JSON (${error.message}).`);
  }
}

function listDirSorted(dirPath) {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  return fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) => {
    return compareStrings(a.name, b.name);
  });
}

function collectLabs(rootDir) {
  const labsDir = path.join(rootDir, "src", "labs");
  const labs = [];

  for (const entry of listDirSorted(labsDir)) {
    if (!entry.isDirectory()) {
      continue;
    }
    const relativePath = path.posix.join("src/labs", entry.name, "meta.json");
    if (!fs.existsSync(path.join(rootDir, relativePath))) {
      continue;
    }
    const data = readJsonFile(rootDir, relativePath);
    assertPlainObject(data, relativePath);
    assertNonEmptyString(data.id, "id", relativePath);
    assertNonEmptyString(data.title, "title", relativePath);
    assertNonEmptyString(data.category, "category", relativePath);

    labs.push({
      ...data,
      path: relativePath
    });
  }

  labs.sort(compareEntries);
  assertUniqueIds(labs, "lab");
  return labs;
}

async function collectComponents(rootDir) {
  const componentsDir = path.join(rootDir, "src", "sim", "components");
  const components = [];

  for (const entry of listDirSorted(componentsDir)) {
    if (!entry.isFile() || !entry.name.endsWith(".js")) {
      continue;
    }
    const relativePath = path.posix.join("src/sim/components", entry.name);
    const fullPath = path.join(rootDir, relativePath);

    let mod;
    try {
      mod = await import(pathToFileURL(fullPath).href);
    } catch (error) {
      throw new Error(`${relativePath}: failed to load component module (${error.message}).`);
    }

    const meta = mod.meta;
    assertPlainObject(meta, relativePath);
    assertNonEmptyString(meta.id, "meta.id", relativePath);
    assertNonEmptyString(meta.title, "meta.title", relativePath);
    assertNonEmptyString(meta.category, "meta.category", relativePath);

    components.push({
      ...meta,
      path: relativePath
    });
  }

  components.sort(compareEntries);
  assertUniqueIds(components, "component");
  return components;
}

function collectCases(rootDir) {
  const casesDir = path.join(rootDir, "cases");
  const cases = [];

  for (const entry of listDirSorted(casesDir)) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) {
      continue;
    }
    const relativePath = path.posix.join("cases", entry.name);
    const data = readJsonFile(rootDir, relativePath);
    assertPlainObject(data, relativePath);
    assertNonEmptyString(data.id, "id", relativePath);
    assertNonEmptyString(data.title, "title", relativePath);

    const record = {
      id: data.id,
      title: data.title,
      path: relativePath
    };
    if (typeof data.domain === "string" && data.domain.trim() !== "") {
      record.domain = data.domain;
    }
    if (typeof data.difficulty === "string" && data.difficulty.trim() !== "") {
      record.difficulty = data.difficulty;
    }

    cases.push(record);
  }

  cases.sort(compareEntries);
  assertUniqueIds(cases, "case");
  return cases;
}

function collectTradeoffs(rootDir) {
  const tradeoffsDir = path.join(rootDir, "data", "tradeoffs");
  const tradeoffs = [];

  for (const entry of listDirSorted(tradeoffsDir)) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) {
      continue;
    }
    const relativePath = path.posix.join("data/tradeoffs", entry.name);
    const data = readJsonFile(rootDir, relativePath);
    assertPlainObject(data, relativePath);
    assertNonEmptyString(data.id, "id", relativePath);
    assertNonEmptyString(data.title, "title", relativePath);

    const optionKeys =
      data.options && typeof data.options === "object" && !Array.isArray(data.options)
        ? Object.keys(data.options).sort(compareStrings)
        : [];
    const sourceCount = Array.isArray(data.sources) ? data.sources.length : 0;

    const record = {
      id: data.id,
      title: data.title,
      options: optionKeys,
      sourceCount,
      path: relativePath
    };
    if (typeof data.summary === "string" && data.summary.trim() !== "") {
      record.summary = data.summary;
    }

    tradeoffs.push(record);
  }

  tradeoffs.sort(compareEntries);
  assertUniqueIds(tradeoffs, "trade-off");
  return tradeoffs;
}

/**
 * Compiles labs, simulation components, case studies, and trade-offs into deterministic
 * JSON index files under `outDir`.
 *
 * @param {object} [options]
 * @param {string} [options.rootDir] Repository root directory to scan.
 * @param {string} [options.outDir] Output directory (absolute, or relative to `rootDir`).
 */
export async function buildCatalog({ rootDir = DEFAULT_ROOT, outDir = DEFAULT_OUT_DIR } = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedOut = path.isAbsolute(outDir) ? outDir : path.join(resolvedRoot, outDir);

  const labs = collectLabs(resolvedRoot);
  const components = await collectComponents(resolvedRoot);
  const cases = collectCases(resolvedRoot);
  const tradeoffs = collectTradeoffs(resolvedRoot);

  const catalog = {
    cases,
    components,
    labs,
    tradeoffs
  };

  const outputs = {
    "labs.json": formatJson(labs),
    "components.json": formatJson(components),
    "cases.json": formatJson(cases),
    "tradeoffs.json": formatJson(tradeoffs),
    "catalog.json": formatJson(catalog)
  };

  fs.mkdirSync(resolvedOut, { recursive: true });
  for (const [filename, content] of Object.entries(outputs)) {
    fs.writeFileSync(path.join(resolvedOut, filename), content, "utf8");
  }

  return {
    outDir: resolvedOut,
    files: Object.keys(outputs),
    counts: {
      labs: labs.length,
      components: components.length,
      cases: cases.length,
      tradeoffs: tradeoffs.length
    },
    catalog
  };
}

const isDirectRun =
  typeof process.argv[1] === "string" &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  buildCatalog()
    .then((result) => {
      console.log(
        `Generated catalog in ${path.relative(DEFAULT_ROOT, result.outDir) || result.outDir}: ` +
          `${result.counts.labs} lab(s), ${result.counts.components} component(s), ` +
          `${result.counts.cases} case(s), ${result.counts.tradeoffs} trade-off(s).`
      );
    })
    .catch((error) => {
      console.error(`Catalog build failed: ${error.message}`);
      process.exitCode = 1;
    });
}
