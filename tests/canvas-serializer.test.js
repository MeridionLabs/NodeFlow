import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import {
  serializeTopology,
  deserializeTopology,
  encodeTopologyToHash,
  decodeTopologyFromHash
} from "../src/canvas/serializer.js";

const topology = {
  nodes: [
    { id: "api", label: "API", x: 20, y: 10, params: { timeout: 200, retries: 2 } },
    { id: "db", label: "数据库 🗄️ café ଓଡ଼ିଆ", x: 40, y: 30 }
  ],
  edges: [{ id: "e1", source: "api", target: "db", label: "read" }]
};

const versioned = { schemaVersion: 1, ...topology };

test("JSON round trips preserve node, edge and nested configuration fields", () => {
  const json = serializeTopology(topology);
  assert.equal(typeof json, "string");
  assert.deepEqual(JSON.parse(json), versioned);
  assert.deepEqual(deserializeTopology(json), versioned);
  assert.deepEqual(deserializeTopology(versioned), versioned);
});

test("canonical JSON and URL hashes are independent of input ordering", () => {
  const first = {
    nodes: [{ id: "b", params: { z: 2, a: 1 } }, { id: "a" }],
    edges: [
      { source: "b", target: "a", label: "return" },
      { source: "a", target: "b", label: "send" }
    ]
  };
  const second = {
    edges: [
      { label: "send", target: "b", source: "a" },
      { label: "return", target: "a", source: "b" }
    ],
    nodes: [{ id: "a" }, { params: { a: 1, z: 2 }, id: "b" }]
  };
  const expected =
    '{"schemaVersion":1,"nodes":[{"id":"a"},{"id":"b","params":{"a":1,"z":2}}],"edges":' +
    '[{"label":"send","source":"a","target":"b"},{"label":"return","source":"b","target":"a"}]}';
  assert.equal(serializeTopology(first), expected);
  assert.equal(serializeTopology(second), expected);
  assert.equal(encodeTopologyToHash(first), encodeTopologyToHash(second));
  assert.deepEqual(
    first.nodes.map((node) => node.id),
    ["b", "a"]
  );
  assert.deepEqual(
    first.edges.map((edge) => edge.source),
    ["b", "a"]
  );
});

test("empty topologies and pretty JSON are supported", () => {
  const empty = { nodes: [], edges: [] };
  const json = serializeTopology(empty, { pretty: true });
  assert.match(json, /\n  "schemaVersion": 1/);
  assert.deepEqual(deserializeTopology(json), { schemaVersion: 1, ...empty });
});

test("rejects missing or unsupported schema versions and malformed structures", () => {
  for (const input of ["{broken", null, "null", "[]", { nodes: [], edges: [] }]) {
    assert.throws(() => deserializeTopology(input), /topology|JSON|schemaVersion/i);
  }
  assert.throws(() => deserializeTopology({ ...versioned, schemaVersion: 2 }), /schemaVersion/i);
  assert.throws(() => serializeTopology({ ...versioned, schemaVersion: 2 }), /schemaVersion/i);
  assert.throws(() => deserializeTopology({ ...versioned, nodes: {} }), /nodes.*array/i);
  assert.throws(() => deserializeTopology({ ...versioned, edges: null }), /edges.*array/i);
});

test("rejects blank, non-string, and duplicate node IDs", () => {
  for (const id of ["", " ", 1, null]) {
    assert.throws(() => serializeTopology({ nodes: [{ id }], edges: [] }), /node.*id/i);
  }
  assert.throws(
    () => deserializeTopology({ schemaVersion: 1, nodes: [{ id: "a" }, { id: "a" }], edges: [] }),
    /duplicate.*id/i
  );
});

test("rejects invalid edge source and target references when importing and exporting", () => {
  for (const endpoint of ["source", "target"]) {
    for (const id of ["missing", undefined, 7]) {
      const invalid = { ...versioned, edges: [{ source: "api", target: "db", [endpoint]: id }] };
      assert.throws(() => deserializeTopology(invalid), new RegExp(endpoint, "i"));
      assert.throws(() => serializeTopology(invalid), new RegExp(endpoint, "i"));
    }
  }
});

test("rejects non-JSON data, sparse entries and unsafe property keys", () => {
  for (const value of [NaN, Infinity, undefined, () => 1, new Date(0)]) {
    assert.throws(
      () => serializeTopology({ nodes: [{ id: "a", value }], edges: [] }),
      /JSON|value|object/i
    );
  }
  assert.throws(() => serializeTopology({ nodes: Array(1), edges: [] }), /node/i);
  const unsafe =
    '{"schemaVersion":1,"nodes":[{"id":"a","__proto__":{"polluted":true}}],"edges":[]}';
  assert.throws(() => deserializeTopology(unsafe), /__proto__|unsafe|forbidden/i);
  assert.equal({}.polluted, undefined);
});

test("UTF-8 hash passes an independent Node Base64URL decoder and round trips", () => {
  const param = encodeTopologyToHash(topology);
  assert.match(param, /^topology=[A-Za-z0-9_-]+$/);
  const token = param.slice("topology=".length);
  assert.deepEqual(JSON.parse(Buffer.from(token, "base64url").toString("utf8")), versioned);
  for (const hash of [token, param, "#" + param, "?" + param, "#/canvas?" + param + "&view=grid"]) {
    assert.deepEqual(decodeTopologyFromHash(hash), versioned);
  }
});

test("decodes an independently encoded JSON payload", () => {
  const token = Buffer.from(JSON.stringify(versioned), "utf8").toString("base64url");
  assert.deepEqual(decodeTopologyFromHash(token), versioned);
});

test("rejects malformed Base64URL, invalid UTF-8, missing and duplicate parameters", () => {
  for (const hash of [
    "",
    "#/canvas",
    "topology=",
    "topology=%%%",
    "topology=A",
    "topology=ab+c",
    "topology=YQ==",
    "#/canvas?other=abc",
    "topology=abc&topology=def"
  ]) {
    assert.throws(() => decodeTopologyFromHash(hash), /hash|Base64URL|parameter/i);
  }
  const invalidUtf8 = Buffer.from([0xc0, 0xaf]).toString("base64url");
  assert.throws(() => decodeTopologyFromHash(invalidUtf8), /UTF-8/i);
  const invalidJson = Buffer.from("{not json", "utf8").toString("base64url");
  assert.throws(() => decodeTopologyFromHash(invalidJson), /JSON/i);
});

test("enforces payload size and graph-count limits in both directions", () => {
  const oversized = { nodes: [{ id: "a", label: "😀".repeat(20_000) }], edges: [] };
  assert.throws(() => serializeTopology(oversized), /size|limit|64 KiB/i);
  const oversizedJson = JSON.stringify({ schemaVersion: 1, ...oversized });
  assert.throws(() => deserializeTopology(oversizedJson), /size|limit|64 KiB/i);
  assert.throws(() => decodeTopologyFromHash("A".repeat(100_001)), /size|limit/i);
  const tooMany = { nodes: Array.from({ length: 1001 }, (_, i) => ({ id: String(i) })), edges: [] };
  assert.throws(() => serializeTopology(tooMany), /limit|at most/i);
});

test("uses indexed node entries rather than a custom iterator that bypasses the count limit", () => {
  const nodes = [{ id: "a" }];
  nodes[Symbol.iterator] = function* () {
    for (let i = 0; i < 1001; i++) yield { id: String(i) };
  };
  const expected = { schemaVersion: 1, nodes: [{ id: "a" }], edges: [] };
  const input = { nodes, edges: [] };
  assert.deepEqual(JSON.parse(serializeTopology(input)), expected);
  assert.deepEqual(decodeTopologyFromHash(encodeTopologyToHash(input)), expected);
  assert.deepEqual(deserializeTopology({ ...input, schemaVersion: 1 }), expected);
});

test("uses indexed edge entries rather than a custom iterator that bypasses the count limit", () => {
  const nodes = [{ id: "a" }];
  const edges = [{ source: "a", target: "a" }];
  edges[Symbol.iterator] = function* () {
    for (let i = 0; i < 1001; i++) yield { source: "a", target: "a" };
  };
  const expected = { schemaVersion: 1, nodes, edges: [{ source: "a", target: "a" }] };
  const input = { nodes, edges };
  assert.deepEqual(JSON.parse(serializeTopology(input)), expected);
  assert.deepEqual(decodeTopologyFromHash(encodeTopologyToHash(input)), expected);
  assert.deepEqual(deserializeTopology({ ...input, schemaVersion: 1 }), expected);
});

test("reads the topology arrays once, including when their getters return changing values", () => {
  let nodeReads = 0;
  let edgeReads = 0;
  const input = {
    schemaVersion: 1,
    get nodes() {
      return ++nodeReads === 1
        ? [{ id: "a" }]
        : Array.from({ length: 1001 }, (_, i) => ({ id: String(i) }));
    },
    get edges() {
      return ++edgeReads === 1 ? [] : Array(1001).fill({ source: "a", target: "a" });
    }
  };
  const expected = { schemaVersion: 1, nodes: [{ id: "a" }], edges: [] };
  assert.deepEqual(JSON.parse(serializeTopology(input)), expected);
  assert.equal(nodeReads, 1);
  assert.equal(edgeReads, 1);
});

test("snapshots graph lengths before reading entries that can append to the arrays", () => {
  const edges = [];
  const nodes = [
    {
      get id() {
        nodes.push(...Array.from({ length: 1000 }, (_, i) => ({ id: String(i) })));
        edges.push(...Array(1001).fill({ source: "a", target: "a" }));
        return "a";
      }
    }
  ];
  const expected = { schemaVersion: 1, nodes: [{ id: "a" }], edges: [] };
  assert.deepEqual(JSON.parse(serializeTopology({ nodes, edges })), expected);
});

test("canonicalizes nested arrays by their JSON positions, not custom iterators", () => {
  const values = [1, 2];
  values[Symbol.iterator] = function* () {
    yield 3;
  };
  const input = { nodes: [{ id: "a", values }], edges: [] };
  assert.deepEqual(JSON.parse(serializeTopology(input)), {
    schemaVersion: 1,
    nodes: [{ id: "a", values: [1, 2] }],
    edges: []
  });
});

test("rejects array lengths that require coercion before checking the count or size", () => {
  let reads = 0;
  const nodes = new Proxy([], {
    get(_array, key) {
      if (key === "length") return { valueOf: () => (++reads === 1 ? 0 : 1001) };
      return { id: String(key) };
    }
  });
  assert.throws(() => serializeTopology({ nodes, edges: [] }), /length/i);

  const values = new Proxy([], {
    get(array, key) {
      return key === "length" ? "0" : array[key];
    }
  });
  assert.throws(() => serializeTopology({ nodes: [{ id: "a", values }], edges: [] }), /length/i);
});

test("round-trips 1000 nodes and edges and rejects a 1001st entry in either array", () => {
  const nodes = Array.from({ length: 1000 }, (_, i) => ({ id: String(i) }));
  const edges = Array.from({ length: 1000 }, (_, i) => ({
    source: String(i),
    target: String((i + 1) % 1000)
  }));
  const input = { schemaVersion: 1, nodes, edges };
  const decoded = decodeTopologyFromHash(encodeTopologyToHash(input));
  assert.equal(decoded.nodes.length, 1000);
  assert.equal(decoded.edges.length, 1000);
  assert.deepEqual(decoded, deserializeTopology(serializeTopology(input)));
  for (const invalid of [
    { ...input, nodes: [...nodes, { id: "1000" }] },
    { ...input, edges: [...edges, edges[0]] }
  ]) {
    assert.throws(() => serializeTopology(invalid), /at most 1000/i);
    assert.throws(() => deserializeTopology(invalid), /at most 1000/i);
    assert.throws(() => encodeTopologyToHash(invalid), /at most 1000/i);
  }
});

test("rejects circular and excessively nested data with a descriptive error", () => {
  const node = { id: "a" };
  node.self = node;
  assert.throws(() => serializeTopology({ nodes: [node], edges: [] }), /depth|circular|nest/i);
  const nested = { schemaVersion: 1, nodes: [{ id: "a" }], edges: [], extra: {} };
  let current = nested.extra;
  for (let i = 0; i < 70; i++) {
    current.child = {};
    current = current.child;
  }
  assert.throws(() => deserializeTopology(JSON.stringify(nested)), /depth|nest/i);
});

test("rejects IDs and endpoints that would disappear from exported JSON", () => {
  const hiddenId = Object.defineProperty({}, "id", { value: "a" });
  const hiddenSource = Object.defineProperty({ target: "a" }, "source", { value: "a" });
  const examples = [
    { nodes: [hiddenId], edges: [{ source: "a", target: "a" }] },
    { nodes: [{ id: "a" }], edges: [hiddenSource] }
  ];
  for (const invalid of examples) {
    assert.throws(() => serializeTopology(invalid), /id|source/i);
    assert.throws(() => deserializeTopology({ schemaVersion: 1, ...invalid }), /id|source/i);
  }
});

test("validates a snapshot of each node rather than reading changing IDs twice", () => {
  let reads = 0;
  const node = {
    get id() {
      return reads++ === 0 ? "a" : "b";
    }
  };
  const json = serializeTopology({ nodes: [node], edges: [{ source: "a", target: "a" }] });
  assert.equal(deserializeTopology(json).nodes[0].id, "a");
  assert.equal(reads, 1);
});

test("stops expanding shared object data when the aggregate size budget is exhausted", () => {
  let reads = 0;
  const shared = {
    get label() {
      if (++reads > 10) throw new Error("continued expanding an oversized graph");
      return "x".repeat(8192);
    }
  };
  const graph = { nodes: [{ id: "a", config: Array(100).fill(shared) }], edges: [] };
  assert.throws(() => serializeTopology(graph), /size|64 KiB/i);
  assert.ok(reads <= 10);
});

test("canonicalizes parallel edges and preserves independent nested data", () => {
  const edges = [
    { source: "a", target: "a", label: "z" },
    { source: "a", target: "a", label: "a" }
  ];
  const input = { schemaVersion: 1, nodes: [{ id: "a", params: { timeout: 1 } }], edges };
  const copy = deserializeTopology(input);
  assert.deepEqual(
    copy.edges.map((edge) => edge.label),
    ["a", "z"]
  );
  assert.equal(
    serializeTopology(input),
    serializeTopology({ ...input, edges: [...edges].reverse() })
  );
  copy.nodes[0].params.timeout = 2;
  assert.equal(input.nodes[0].params.timeout, 1);
});

test("accepts exactly 64 KiB of JSON and rejects larger decoded hash payloads", () => {
  const empty = { schemaVersion: 1, nodes: [{ id: "a", label: "" }], edges: [] };
  const overhead = Buffer.byteLength(JSON.stringify(empty));
  const exact = { ...empty, nodes: [{ id: "a", label: "x".repeat(65_536 - overhead) }] };
  assert.equal(Buffer.byteLength(serializeTopology(exact)), 65_536);
  assert.deepEqual(decodeTopologyFromHash(encodeTopologyToHash(exact)), exact);
  exact.nodes[0].label += "x";
  const token = Buffer.from(JSON.stringify(exact)).toString("base64url");
  assert.throws(() => decodeTopologyFromHash(token), /64 KiB|size/i);
  assert.throws(() => decodeTopologyFromHash("YR"), /non-canonical Base64URL/i);
});
