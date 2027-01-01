import test from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../src/sim/engine.js";

/** Deterministic test component: random jitter comes from ctx.rng(), never Math.random(). */
function createService(params) {
  return {
    onRequest(req, ctx) {
      const jitter = Math.floor(ctx.rng() * 5);
      const nextHops = ctx.outgoingEdges.map((edge) => ({
        targetNodeId: edge.targetNodeId,
        edgeId: edge.edgeId
      }));
      return { status: "ok", serviceTimeMs: params.baseMs + jitter, nextHops };
    }
  };
}

const registry = { service: createService };

const topology = {
  nodes: [
    { id: "lb", componentId: "service", params: { baseMs: 5 }, concurrency: 1, maxQueue: 2 },
    { id: "db", componentId: "service", params: { baseMs: 3 } }
  ],
  edges: [{ id: "lb-db", from: "lb", to: "db" }]
};

function runTrace(seed) {
  const engine = createEngine({ ...topology, registry, seed });
  engine.sendRequest("lb", { path: "/" });
  engine.sendRequest("lb", { path: "/x" });
  engine.sendRequest("lb", { path: "/y" });
  return engine.stepUntil(1000);
}

test("identical topology and seed produce identical event traces", () => {
  assert.deepEqual(runTrace(42), runTrace(42));
});

test("a different seed changes the trace", () => {
  assert.notDeepEqual(runTrace(42), runTrace(43));
});

test("requests flow through the wired graph and complete", () => {
  const engine = createEngine({ ...topology, registry, seed: 7 });
  engine.sendRequest("lb");
  const events = engine.stepUntil(1000);
  const types = events.map((event) => event.type);

  assert.ok(types.includes("arrive"));
  assert.ok(types.includes("complete"));
  assert.ok(types.includes("done"));
  assert.equal(engine.getNodeState("lb").inFlight, 0);
  assert.equal(engine.getNodeState("db").queueDepth, 0);
});

test("nodes reject with 503 queue_overflow when maxQueue is exceeded", () => {
  const engine = createEngine({
    nodes: [
      { id: "svc", componentId: "service", params: { baseMs: 10 }, concurrency: 1, maxQueue: 1 }
    ],
    edges: [],
    registry,
    seed: 1
  });

  engine.sendRequest("svc");
  engine.sendRequest("svc");
  engine.sendRequest("svc");

  const rejects = engine.stepUntil(0).filter((event) => event.type === "reject");

  assert.equal(rejects.length, 1);
  assert.equal(rejects[0].status, 503);
  assert.equal(rejects[0].reason, "queue_overflow");
});
