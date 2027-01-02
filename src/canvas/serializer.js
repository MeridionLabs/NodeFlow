/** Versioned topology JSON and URL sharing, without DOM or Node-specific APIs. */
const SCHEMA_VERSION = 1;
const MAX_JSON_BYTES = 64 * 1024;
const MAX_HASH_LENGTH = 100_000;
const MAX_ENTRIES = 1_000;
const MAX_DEPTH = 64;
const PARAM = "topology";

const encoder = new globalThis.TextEncoder();
const decoder = new globalThis.TextDecoder("utf-8", { fatal: true });

function fail(message) {
  throw new Error(`Invalid topology: ${message}`);
}

function isRecord(value) {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function arrayLength(array, path) {
  const length = array.length;
  if (!Number.isSafeInteger(length) || length < 0) {
    fail(`${path} has an invalid array length`);
  }
  return length;
}

// Count a lower bound on serialized bytes while traversing. This bounds
// expansion of shared object references before cloning or stringifying them.
// The exact UTF-8 byte check below also accounts for escaping and Unicode.
function consume(budget, count) {
  budget.remaining -= count;
  if (budget.remaining < 0) fail("JSON payload exceeds 64 KiB");
}

// Preserve JSON-compatible fields (including component-specific configuration)
// while making their key order deterministic and avoiding unsafe object keys.
function canonicalize(value, path, budget, depth = 0) {
  if (depth > MAX_DEPTH) fail(`${path} exceeds the nesting depth limit (or is circular)`);
  if (value === null || typeof value === "boolean") {
    consume(budget, String(value).length);
    return value;
  }
  if (typeof value === "string") {
    consume(budget, value.length + 2);
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    consume(budget, String(value).length);
    return value;
  }
  if (Array.isArray(value)) {
    const length = arrayLength(value, path);
    consume(budget, 2 + Math.max(0, length - 1));
    // JSON arrays are indexed collections; custom iterators can yield unrelated
    // values or more entries than the bounded length.
    return Array.from({ length }, (_, i) =>
      canonicalize(value[i], `${path}[${i}]`, budget, depth + 1)
    );
  }
  if (!isRecord(value)) fail(`${path} must contain only JSON values`);

  const keys = Object.keys(value);
  consume(budget, 2 + Math.max(0, keys.length - 1));
  return Object.fromEntries(
    keys.sort().map((key) => {
      if (["__proto__", "constructor", "prototype"].includes(key)) {
        fail(`${path} contains unsafe key "${key}"`);
      }
      consume(budget, key.length + 3);
      return [key, canonicalize(value[key], `${path}.${key}`, budget, depth + 1)];
    })
  );
}

function normalize(topology, requireVersion) {
  if (!isRecord(topology)) fail("expected a topology object");
  if (
    (requireVersion || Object.hasOwn(topology, "schemaVersion")) &&
    topology.schemaVersion !== SCHEMA_VERSION
  ) {
    fail("unsupported or missing schemaVersion (expected 1)");
  }
  // Capture the arrays and their lengths once, before reading individual entries.
  const inputNodes = topology.nodes;
  const inputEdges = topology.edges;
  if (!Array.isArray(inputNodes)) fail("nodes must be an array");
  if (!Array.isArray(inputEdges)) fail("edges must be an array");
  const nodeCount = arrayLength(inputNodes, "nodes");
  const edgeCount = arrayLength(inputEdges, "edges");
  if (nodeCount > MAX_ENTRIES || edgeCount > MAX_ENTRIES) {
    fail(`nodes and edges must each have at most ${MAX_ENTRIES} entries`);
  }

  const budget = { remaining: MAX_JSON_BYTES };
  const ids = new Set();
  const nodes = Array.from({ length: nodeCount }, (_, i) => {
    const node = inputNodes[i];
    if (!isRecord(node)) fail(`nodes[${i}] must be an object`);
    const copy = canonicalize(node, `nodes[${i}]`, budget, 1);
    if (!Object.hasOwn(copy, "id") || typeof copy.id !== "string" || !copy.id.trim()) {
      fail(`nodes[${i}].id must be a non-empty string`);
    }
    if (ids.has(copy.id)) fail(`duplicate node ID "${copy.id}"`);
    ids.add(copy.id);
    return copy;
  });

  const edges = Array.from({ length: edgeCount }, (_, i) => {
    const edge = inputEdges[i];
    if (!isRecord(edge)) fail(`edges[${i}] must be an object`);
    const copy = canonicalize(edge, `edges[${i}]`, budget, 1);
    for (const endpoint of ["source", "target"]) {
      if (
        !Object.hasOwn(copy, endpoint) ||
        typeof copy[endpoint] !== "string" ||
        !ids.has(copy[endpoint])
      ) {
        fail(`edges[${i}].${endpoint} must reference an existing node ID`);
      }
    }
    return copy;
  });

  nodes.sort((a, b) => compare(a.id, b.id));
  // Parallel edges can share endpoints; compare their full canonical data
  // to make the order independent of the input even without edge IDs.
  edges.sort(
    (a, b) =>
      compare(a.source, b.source) ||
      compare(a.target, b.target) ||
      compare(JSON.stringify(a), JSON.stringify(b))
  );

  const extra = Object.fromEntries(
    Object.keys(topology)
      .filter((key) => !["schemaVersion", "nodes", "edges"].includes(key))
      .map((key) => [key, topology[key]])
  );
  return {
    schemaVersion: SCHEMA_VERSION,
    nodes,
    edges,
    ...canonicalize(extra, "topology", budget)
  };
}

function checkJsonSize(json) {
  if (json.length > MAX_JSON_BYTES || encoder.encode(json).length > MAX_JSON_BYTES) {
    fail("JSON payload exceeds 64 KiB");
  }
}

/**
 * Serialize a topology to schema-version-1 JSON without mutating it.
 * Nodes are sorted by ID, edges by endpoints then canonical content.
 * @param {{nodes: object[], edges: object[], schemaVersion?: number}} topology
 * @param {{pretty?: boolean}} [options]
 * @returns {string}
 */
export function serializeTopology(topology, options = {}) {
  if (!isRecord(options)) fail("options must be an object");
  const json = JSON.stringify(normalize(topology, false), null, options.pretty ? 2 : undefined);
  checkJsonSize(json);
  return json;
}

/**
 * Import a version-1 JSON string or already-parsed object.
 * Returns a canonical copy and rejects invalid schemas and dangling edges.
 * @param {string | object} input
 * @returns {object}
 */
export function deserializeTopology(input) {
  let value = input;
  if (typeof input === "string") {
    checkJsonSize(input);
    try {
      value = JSON.parse(input);
    } catch {
      fail("malformed JSON");
    }
  }
  const normalized = normalize(value, true);
  checkJsonSize(JSON.stringify(normalized));
  return normalized;
}

function toBase64Url(bytes) {
  let binary = "";
  // Avoid spreading the entire payload into a single function call.
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return globalThis.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Encode as an unpadded UTF-8 Base64URL parameter (topology=...).
 * Append to a canvas route, e.g. `#/canvas?${encodeTopologyToHash(topology)}`.
 * @param {object} topology
 * @returns {string}
 */
export function encodeTopologyToHash(topology) {
  const encoded = toBase64Url(encoder.encode(serializeTopology(topology)));
  return `${PARAM}=${encoded}`;
}

/**
 * Decode a raw Base64URL value, a topology parameter or a route hash.
 * Reject oversized payloads before decoding and invalid UTF-8 before parsing.
 * @param {string} hashOrParam
 * @returns {object}
 */
export function decodeTopologyFromHash(hashOrParam) {
  if (typeof hashOrParam !== "string") fail("hash must be a string");
  if (hashOrParam.length > MAX_HASH_LENGTH) fail("URL hash exceeds the size limit");

  const hash = hashOrParam.replace(/^#/, "");
  let encoded = hash;
  if (/[?=&]/.test(hash)) {
    const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : hash;
    const params = new globalThis.URLSearchParams(query).getAll(PARAM);
    if (params.length !== 1) fail("expected exactly one topology parameter");
    [encoded] = params;
  }

  if (!/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length % 4 === 1) {
    fail("malformed Base64URL topology parameter");
  }
  if (Math.floor((encoded.length * 3) / 4) > MAX_JSON_BYTES) {
    fail("JSON payload exceeds 64 KiB");
  }

  let bytes;
  try {
    const binary = globalThis.atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    fail("malformed Base64URL topology parameter");
  }
  if (toBase64Url(bytes) !== encoded) fail("non-canonical Base64URL topology parameter");

  let json;
  try {
    json = decoder.decode(bytes);
  } catch {
    fail("malformed UTF-8 topology parameter");
  }
  return deserializeTopology(json);
}
