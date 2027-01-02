import test from "node:test";
import assert from "node:assert/strict";
import { createQueue, meta } from "../../src/sim/components/queue.js";
import { createEngine } from "../../src/sim/engine.js";
import { createRng } from "../../src/sim/rng.js";

const outgoingEdges = [
  { id: "work", targetNodeId: "worker" },
  { edgeId: "dead", target: "dlq" }
];

test("queue exports required meta fields", () => {
  assert.equal(meta.id, "queue");
  assert.equal(meta.title, "Message Queue");
  assert.equal(meta.category, "messaging");
  assert.equal(meta.params.maxDepth, 100);
  assert.equal(meta.params.processTimeMs, 10);
  assert.equal(meta.params.maxRetries, 3);
});

test("enqueues and forwards messages in order with growing consumer lag", () => {
  const queue = createQueue({ processTimeMs: 10 });
  const ctx = { clockMs: 100, outgoingEdges: [outgoingEdges[0]] };

  const first = queue.onRequest({ id: "m1" }, ctx);
  assert.deepEqual(first, {
    status: "ok",
    serviceTimeMs: 10,
    attempts: 1,
    lagMs: 0,
    nextHops: [{ targetNodeId: "worker", edgeId: "work" }]
  });

  const second = queue.onRequest({ id: "m2" }, ctx);
  assert.equal(second.lagMs, 10);
  assert.equal(second.serviceTimeMs, 20);

  assert.deepEqual(queue.getStats(), {
    enqueued: 2,
    dequeued: 0,
    depth: 2,
    dlqCount: 0,
    retries: 0,
    overflowed: 0,
    currentLagMs: 20,
    averageLagMs: 5
  });
});

test("drains the backlog exactly when processing time has passed", () => {
  const queue = createQueue({ processTimeMs: 10 });
  queue.onRequest({}, { clockMs: 0 });
  queue.onRequest({}, { clockMs: 0 });

  assert.equal(queue.getStats(9).depth, 2);
  const halfway = queue.getStats(10);
  assert.equal(halfway.depth, 1);
  assert.equal(halfway.dequeued, 1);
  assert.equal(halfway.currentLagMs, 10);

  const drained = queue.getStats(20);
  assert.equal(drained.depth, 0);
  assert.equal(drained.dequeued, 2);
  assert.equal(drained.currentLagMs, 0);

  // An idle consumer starts at the arrival time, not at the end of the old backlog.
  assert.equal(queue.onRequest({}, { clockMs: 500 }).serviceTimeMs, 10);
});

test("rejects messages when the backlog is full and accepts them again after draining", () => {
  const queue = createQueue({ maxDepth: 2, processTimeMs: 10 });
  queue.onRequest({}, { clockMs: 0, outgoingEdges });
  queue.onRequest({}, { clockMs: 0, outgoingEdges });

  assert.deepEqual(queue.onRequest({}, { clockMs: 9, outgoingEdges }), {
    status: "failed",
    reason: "queue_overflow",
    serviceTimeMs: 0,
    nextHops: []
  });
  assert.equal(queue.getStats().overflowed, 1);
  assert.equal(queue.getStats().enqueued, 2);

  assert.equal(queue.onRequest({}, { clockMs: 10, outgoingEdges }).status, "ok");
  assert.equal(createQueue({ maxDepth: 0 }).onRequest({}).reason, "queue_overflow");
});

test("retries a failing message and forwards it once an attempt succeeds", () => {
  const queue = createQueue({ processTimeMs: 10, maxRetries: 3, dlqEdgeId: "dead" });
  const result = queue.onRequest({ failAttempts: 3 }, { clockMs: 0, outgoingEdges });

  assert.equal(result.status, "ok");
  assert.equal(result.attempts, 4);
  assert.equal(result.serviceTimeMs, 40);
  assert.deepEqual(result.nextHops, [{ targetNodeId: "worker", edgeId: "work" }]);
  assert.equal(queue.getStats(40).dlqCount, 0);
  assert.equal(queue.getStats().retries, 3);
});

test("sends a message to the DLQ edge after maxRetries", () => {
  const queue = createQueue({ processTimeMs: 10, maxRetries: 2, dlqEdgeId: "dead" });
  const result = queue.onRequest({ poison: true }, { clockMs: 0, outgoingEdges });

  assert.equal(result.status, "failed");
  assert.equal(result.reason, "max_retries_exceeded");
  assert.equal(result.attempts, 3);
  assert.equal(result.serviceTimeMs, 30);
  assert.deepEqual(result.nextHops, [{ targetNodeId: "dlq", edgeId: "dead" }]);

  // The poison message blocks the consumer until its last attempt is over.
  assert.equal(queue.getStats(29).dlqCount, 0);
  const stats = queue.getStats(30);
  assert.equal(stats.dlqCount, 1);
  assert.equal(stats.dequeued, 0);
  assert.equal(stats.depth, 0);
});

test("counts dead-lettered messages without forwarding them when no DLQ edge is set", () => {
  const queue = createQueue({ maxRetries: 0, processTimeMs: 1 });
  const result = queue.onRequest({ poison: true }, { clockMs: 0, outgoingEdges });
  assert.equal(result.attempts, 1);
  assert.deepEqual(result.nextHops, []);
  assert.equal(queue.getStats(1).dlqCount, 1);
});

test("failureRate draws from ctx.rng and is reproducible for the same seed", () => {
  function run(seed) {
    const queue = createQueue({ failureRate: 0.5, maxRetries: 1, processTimeMs: 1 });
    const rng = createRng(seed);
    return Array.from({ length: 50 }, (_, i) => queue.onRequest({}, { clockMs: i * 5, rng }));
  }
  const results = run(7);
  assert.deepEqual(results, run(7));
  assert.ok(results.some((result) => result.status === "ok"));
  assert.ok(results.some((result) => result.reason === "max_retries_exceeded"));
});

test("respects ctx.isDown without touching the backlog", () => {
  const queue = createQueue();
  assert.deepEqual(queue.onRequest({}, { clockMs: 0, isDown: true, outgoingEdges }), {
    status: "failed",
    reason: "node_down",
    serviceTimeMs: 0,
    nextHops: []
  });
  assert.equal(queue.getStats().enqueued, 0);
  assert.equal(queue.getStats().averageLagMs, 0);
});

test("falls back to defaults for invalid params", () => {
  const queue = createQueue({ maxDepth: "many", processTimeMs: NaN, maxRetries: undefined });
  const result = queue.onRequest({ poison: true }, { clockMs: 0 });
  assert.equal(result.attempts, meta.params.maxRetries + 1);
  assert.equal(result.serviceTimeMs, 4 * meta.params.processTimeMs);
});

test("runs in the engine and routes poison messages to the DLQ node", () => {
  const sink = () => ({ onRequest: () => ({ status: "ok", serviceTimeMs: 0, nextHops: [] }) });
  const engine = createEngine({
    nodes: [
      {
        id: "q",
        componentId: "queue",
        concurrency: 10,
        params: { processTimeMs: 10, maxRetries: 1, dlqEdgeId: "dead" }
      },
      { id: "worker", componentId: "sink" },
      { id: "dlq", componentId: "sink" }
    ],
    edges: [
      { id: "work", from: "q", to: "worker" },
      { id: "dead", from: "q", to: "dlq" }
    ],
    registry: { queue: createQueue, sink }
  });
  engine.sendRequest("q");
  engine.sendRequest("q", { poison: true });
  engine.sendRequest("q");

  const done = engine
    .stepUntil(1000)
    .filter((event) => event.type === "done")
    .map(({ t, nodeId, requestId }) => ({ t, nodeId, requestId }));
  assert.deepEqual(done, [
    { t: 10, nodeId: "worker", requestId: "r1" },
    { t: 30, nodeId: "dlq", requestId: "r2" },
    { t: 40, nodeId: "worker", requestId: "r3" }
  ]);
});
