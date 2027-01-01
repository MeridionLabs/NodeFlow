import test from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../../src/sim/engine.js";
import { meta, createClient } from "../../src/sim/components/client.js";
import { createCache } from "../../src/sim/components/cache.js";

function createSeededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("client exports required meta fields", () => {
  assert.equal(meta.id, "client");
  assert.equal(typeof meta.params.rps, "number");
  assert.equal(typeof meta.params.readRatio, "number");
  assert.ok(meta.params.arrivalMode === "constant" || meta.params.arrivalMode === "poisson");
  assert.equal(typeof meta.params.payloadBytes, "number");
});

test("constant arrival mode emits deterministic interval and request metadata", () => {
  const clientA = createClient({
    rps: 100,
    readRatio: 0.8,
    arrivalMode: "constant",
    payloadBytes: 512,
    keySpace: 50
  });
  const clientB = createClient({
    rps: 100,
    readRatio: 0.8,
    arrivalMode: "constant",
    payloadBytes: 512,
    keySpace: 50
  });

  const rngA = createSeededRng(123);
  const rngB = createSeededRng(123);
  const outgoingEdges = [{ id: "e1", targetNodeId: "api" }];

  const traceA = [];
  const traceB = [];
  for (let i = 0; i < 10; i += 1) {
    traceA.push(clientA.onRequest({}, { clockMs: i * 10, rng: rngA, outgoingEdges }));
    traceB.push(clientB.onRequest({}, { clockMs: i * 10, rng: rngB, outgoingEdges }));
  }

  assert.deepEqual(traceA, traceB);

  for (const res of traceA) {
    assert.equal(res.status, "ok");
    assert.equal(res.serviceTimeMs, 10);
    assert.ok(res.method === "GET" || res.method === "POST");
    assert.match(res.key, /^key:\d+$/);
    assert.equal(res.payloadBytes, 512);
    assert.deepEqual(res.nextHops, [{ targetNodeId: "api", edgeId: "e1" }]);
  }
});

test("poisson arrival mode uses ctx.rng() for deterministic jitter", () => {
  const params = {
    rps: 50,
    readRatio: 0.5,
    arrivalMode: "poisson",
    payloadBytes: 256,
    keySpace: 100
  };

  const run = (seed) => {
    const client = createClient(params);
    const rng = createSeededRng(seed);
    const intervals = [];
    for (let i = 0; i < 20; i += 1) {
      const res = client.onRequest({}, { clockMs: 0, rng });
      intervals.push(res.serviceTimeMs);
    }
    return intervals;
  };

  const seq1 = run(99);
  const seq2 = run(99);
  const seqDifferent = run(100);

  assert.deepEqual(seq1, seq2);
  assert.notDeepEqual(seq1, seqDifferent);
  assert.ok(seq1.every((ms) => Number.isFinite(ms) && ms >= 0));
  assert.ok(new Set(seq1).size > 1);
});

test("respects readRatio boundaries and tracks stats", () => {
  const readOnly = createClient({ rps: 10, readRatio: 1, payloadBytes: 128 });
  const writeOnly = createClient({ rps: 10, readRatio: 0, payloadBytes: 256 });
  const rng = createSeededRng(7);

  for (let i = 0; i < 5; i += 1) {
    assert.equal(readOnly.onRequest({}, { rng }).method, "GET");
    assert.equal(writeOnly.onRequest({}, { rng }).method, "POST");
  }

  assert.deepEqual(readOnly.getStats(), {
    emitted: 5,
    reads: 5,
    writes: 0,
    totalBytes: 640
  });
  assert.deepEqual(writeOnly.getStats(), {
    emitted: 5,
    reads: 0,
    writes: 5,
    totalBytes: 1280
  });
});

test("integrates with simulation engine and forwards generated key to downstream cache", () => {
  const engine = createEngine({
    nodes: [
      {
        id: "client",
        componentId: "client",
        params: {
          rps: 100,
          readRatio: 0.8,
          arrivalMode: "poisson",
          payloadBytes: 1024,
          keySpace: 5
        }
      },
      {
        id: "cache",
        componentId: "cache",
        params: { capacity: 10, ttlMs: 60000, serviceTimeMs: 2 }
      }
    ],
    edges: [{ id: "c-cache", from: "client", to: "cache" }],
    registry: { client: createClient, cache: createCache },
    seed: 42
  });

  engine.sendRequest("client");
  engine.sendRequest("client");
  const events = engine.stepUntil(1000);

  const cacheArrives = events.filter((e) => e.type === "arrive" && e.nodeId === "cache");
  const dones = events.filter((e) => e.type === "done" && e.nodeId === "cache");

  assert.equal(cacheArrives.length, 2);
  assert.equal(dones.length, 2);
});

test("respects ctx.isDown", () => {
  const client = createClient({ rps: 100 });
  const res = client.onRequest(
    {},
    { clockMs: 0, isDown: true, outgoingEdges: [{ id: "e1", targetNodeId: "api" }] }
  );

  assert.equal(res.status, "failed");
  assert.equal(res.reason, "node_down");
  assert.deepEqual(res.nextHops, []);
  assert.equal(client.getStats().emitted, 0);
});
