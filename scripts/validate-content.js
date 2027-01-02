import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import process from "node:process";
import Ajv from "ajv";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];
const usedIds = new Map();

function report(file, message) {
  errors.push(`${file}: ${message}`);
}

function readJson(file) {
  const fullPath = path.join(ROOT, file);

  if (!fs.existsSync(fullPath)) {
    report(file, "File does not exist.");
    return undefined;
  }

  try {
    return JSON.parse(fs.readFileSync(fullPath, "utf8"));
  } catch (error) {
    report(file, `Invalid JSON: ${error.message}`);
    return undefined;
  }
}

const require = createRequire(import.meta.url);
const ajv = new Ajv({ allErrors: true, jsonPointers: true });
const validateCatalog = ajv.compile(require("../schemas/catalog.schema.json"));
const validateCase = ajv.compile(require("../schemas/case-study.schema.json"));

function matchesSchema(validate, data, file) {
  if (data === undefined) return false;
  if (validate(data)) return true;

  for (const error of validate.errors) {
    report(file, `${error.dataPath || "/"} ${error.message}`);
  }
  return false;
}

function requireFields(data, fields, file) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    report(file, "Expected a JSON object.");
    return false;
  }

  for (const field of fields) {
    if (data[field] === undefined || data[field] === null || data[field] === "") {
      report(file, `Missing required field: "${field}".`);
    }
  }

  return true;
}

function validateId(id, file, expectedName = null) {
  if (typeof id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
    report(file, `Invalid ID "${id}". Use lowercase kebab-case.`);
    return;
  }

  if (expectedName && id !== expectedName) {
    report(file, `ID "${id}" must match its filename or directory name "${expectedName}".`);
  }

  if (usedIds.has(id)) {
    report(file, `Duplicate ID "${id}". Already used in ${usedIds.get(id)}.`);
  } else {
    usedIds.set(id, file);
  }
}

function validateLinks(value, file, currentPath = "") {
  if (Array.isArray(value)) {
    value.forEach((item, index) => validateLinks(item, file, `${currentPath}[${index}]`));
    return;
  }

  if (!value || typeof value !== "object") {
    return;
  }

  for (const [key, item] of Object.entries(value)) {
    const fieldPath = currentPath ? `${currentPath}.${key}` : key;

    if (typeof item === "string" && /(url|link|href)$/i.test(key) && item.trim() !== "") {
      try {
        const url = new URL(item);

        if (!["http:", "https:"].includes(url.protocol)) {
          report(file, `Invalid link in "${fieldPath}": only HTTP(S) URLs are allowed.`);
        }
      } catch {
        report(file, `Invalid URL in "${fieldPath}": "${item}".`);
      }
    } else if (typeof item === "object" && item !== null) {
      validateLinks(item, file, fieldPath);
    }
  }
}

function getJsonFiles(directory, filter = () => true) {
  const fullPath = path.join(ROOT, directory);

  if (!fs.existsSync(fullPath)) {
    return [];
  }

  return fs
    .readdirSync(fullPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .filter((entry) => filter(entry.name))
    .map((entry) => path.posix.join(directory, entry.name));
}

// 1. Validate the catalog.
const catalogFile = "data/catalog.json";
const catalog = readJson(catalogFile);

if (matchesSchema(validateCatalog, catalog, catalogFile)) {
  catalog.forEach((entry, index) => {
    const entryFile = `${catalogFile}[${index}]`;
    validateId(entry.id, entryFile);
    validateLinks(entry, entryFile);
  });
}

// 2. Validate case study JSON files.
for (const file of getJsonFiles("cases")) {
  const data = readJson(file);

  if (matchesSchema(validateCase, data, file)) {
    const filename = path.basename(file, ".json");
    validateId(data.id, file, filename);
    validateLinks(data, file);
  }
}

// 3. Validate Concept Lab metadata.
const labsDirectory = path.join(ROOT, "src/labs");

if (fs.existsSync(labsDirectory)) {
  for (const entry of fs.readdirSync(labsDirectory, { withFileTypes: true })) {
    if (!entry.isDirectory()) {
      continue;
    }

    const file = path.posix.join("src/labs", entry.name, "meta.json");

    if (!fs.existsSync(path.join(ROOT, file))) {
      continue;
    }

    const data = readJson(file);

    if (
      requireFields(
        data,
        ["id", "title", "category", "difficulty", "estimatedMinutes", "summary"],
        file
      )
    ) {
      validateId(data.id, file, entry.name);
      validateLinks(data, file);
    }
  }
}

// 4. Print the results.
if (errors.length > 0) {
  console.error(`\nContent validation failed with ${errors.length} error(s):\n`);

  for (const error of errors) {
    console.error(`- ${error}`);
  }

  process.exitCode = 1;
} else {
  console.log("Content validation passed.");
}
