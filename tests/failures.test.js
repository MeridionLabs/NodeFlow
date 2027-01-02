import test from "node:test";
import assert from "node:assert/strict";
import { createFailureController } from "../src/sim/failures.js";
import { createEngine } from "../src/sim/engine.js";
import { createRng } from "../src/sim/rng.js";

test("empty controller leaves all queries at neutral defaults", () => {
  const failures = createFailureController();
  assert.equal(failures.isNodeDown("api", 0), false);
  assert.equal(failures.getAddedLatencyMs("api", 0, createRng(1)), 0);
  assert.equal(failures.shouldDropPacket("edge-1", 0, createRng(1)), false);
  assert.equal(failures.getTrafficMultiplier(0), 1);
});

test("kill_node respects half-open [startMs, endMs) window boundaries", () => {
  const failures = createFailureController([
    { type: "kill_node", nodeId: "db", startMs: 100, endMs: 250 }
  ]);
  assert.equal(failures.isNodeDown("db", 99), false);
  assert.equal(failures.isNodeDown("db", 100), true);
  assert.equal(failures.isNodeDown("db", 249), true);
  assert.equal(failures.isNodeDown("db", 250), false);
  assert.equal(failures.isNodeDown("api", 150), false);
});

test("latency_spike sums overlapping spikes and replays deterministically with jitter", () => {
  const scenarios = [
    {
      type: "latency_spike",
      nodeId: "api",
      startMs: 10,
      endMs: 50,
      addedLatencyMs: 20,
      jitterMs: 10
    },
    { type: "latency_spike", nodeId: "api", startMs: 30, endMs: 70, addedLatencyMs: 15 }
  ];
  const controller = createFailureController(scenarios);

  assert.equal(controller.getAddedLatencyMs("api", 9, createRng(7)), 0);
  assert.equal(controller.getAddedLatencyMs("api", 50, createRng(7)), 15);
  assert.equal(controller.getAddedLatencyMs("api", 70, createRng(7)), 0);

  const sampleA = controller.getAddedLatencyMs("api", 35, createRng(42));
  const sampleB = controller.getAddedLatencyMs("api", 35, createRng(42));
  assert.equal(sampleA, sampleB);
  assert.ok(sampleA >= 35 && sampleA < 45);
});

test("packet_drop combines overlapping probabilities and replays identically", () => {
  const controller = createFailureController([
    { type: "packet_drop", edgeId: "e1", startMs: 0, endMs: 100, probability: 0.5 },
    { type: "packet_drop", edgeId: "e1", startMs: 20, endMs: 60, probability: 0.5 },
    { type: "packet_drop", edgeId: "e-always", startMs: 0, endMs: 50, probability: 1 },
    { type: "packet_drop", edgeId: "e-never", startMs: 0, endMs: 50, probability: 0 }
  ]);

  assert.equal(controller.shouldDropPacket("e-always", 10), true);
  assert.equal(controller.shouldDropPacket("e-never", 10), false);
  assert.equal(controller.shouldDropPacket("e1", 100, createRng(1)), false);

  const run = (seed) => {
    const rng = createRng(seed);
    return Array.from({ length: 20 }, () => controller.shouldDropPacket("e1", 30, rng));
  };
  assert.deepEqual(run(99), run(99));
  assert.ok(run(99).includes(true));
  assert.ok(run(99).includes(false));
});

test("traffic_burst multiplies overlapping multipliers within window", () => {
  const controller = createFailureController([
    { type: "traffic_burst", startMs: 10, endMs: 40, multiplier: 2 },
    { type: "traffic_burst", startMs: 20, endMs: 50, multiplier: 3 }
  ]);
  assert.equal(controller.getTrafficMultiplier(9), 1);
  assert.equal(controller.getTrafficMultiplier(10), 2);
  assert.equal(controller.getTrafficMultiplier(25), 6);
  assert.equal(controller.getTrafficMultiplier(40), 3);
  assert.equal(controller.getTrafficMultiplier(50), 1);
});

test("validation rejects invalid scenario definitions and missing rng when needed", () => {
  assert.throws(() => createFailureController("bad"), /array/);
  assert.throws(() => createFailureController([null]), /plain object/);
  assert.throws(
    () => createFailureController([{ type: "unknown", startMs: 0, endMs: 10 }]),
    /unsupported type/
  );
  assert.throws(
    () => createFailureController([{ type: "kill_node", nodeId: "a", startMs: -1, endMs: 10 }]),
    /startMs/
  );
  assert.throws(
    () => createFailureController([{ type: "kill_node", nodeId: "a", startMs: 10, endMs: 10 }]),
    /endMs/
  );
  assert.throws(
    () => createFailureController([{ type: "kill_node", nodeId: "", startMs: 0, endMs: 10 }]),
    /nodeId/
  );
  assert.throws(
    () =>
      createFailureController([
        { type: "latency_spike", nodeId: "a", startMs: 0, endMs: 10, addedLatencyMs: -5 }
      ]),
    /addedLatencyMs/
  );
  assert.throws(
    () =>
      createFailureController([
        { type: "packet_drop", edgeId: "e1", startMs: 0, endMs: 10, probability: 1.5 }
      ]),
    /probability/
  );
  assert.throws(
    () =>
      createFailureController([
        { type: "packet_drop", edgeId: "", startMs: 0, endMs: 10, probability: 0.5 }
      ]),
    /edgeId/
  );
  assert.throws(
    () =>
      createFailureController([{ type: "traffic_burst", startMs: 0, endMs: 10, multiplier: 0 }]),
    /multiplier/
  );

  const jitterController = createFailureController([
    { type: "latency_spike", nodeId: "a", startMs: 0, endMs: 10, addedLatencyMs: 5, jitterMs: 5 }
  ]);
  assert.throws(() => jitterController.getAddedLatencyMs("a", 5), /rng/);

  const dropController = createFailureController([
    { type: "packet_drop", edgeId: "e1", startMs: 0, endMs: 10, probability: 0.5 }
  ]);
  assert.throws(() => dropController.shouldDropPacket("e1", 5), /rng/);
});

test("engine stays backwards compatible without failures and enforces injected faults when provided", () => {
  const registry = {
    svc: () => ({
      onRequest(_req, ctx) {
        return {
          status: "ok",
          serviceTimeMs: 10,
          nextHops: ctx.outgoingEdges.map((edge) => ({
            targetNodeId: edge.targetNodeId,
            edgeId: edge.edgeId
          }))
        };
      }
    })
  };
  const baseTopology = {
    nodes: [
      { id: "api", componentId: "svc" },
      { id: "db", componentId: "svc" }
    ],
    edges: [{ id: "api-db", from: "api", to: "db" }],
    registry,
    seed: 12
  };

  // Without failures: baseline completes both hops in 20ms.
  const baseline = createEngine(baseTopology);
  baseline.sendRequest("api");
  const baseEvents = baseline.stepUntil(100);
  assert.ok(baseEvents.some((e) => e.type === "done" && e.nodeId === "db" && e.t === 20));

  // With latency spike on api (+15ms) and packet drop on api-db at t=25ms.
  const failures = createFailureController([
    { type: "latency_spike", nodeId: "api", startMs: 0, endMs: 10, addedLatencyMs: 15 },
    { type: "packet_drop", edgeId: "api-db", startMs: 20, endMs: 30, probability: 1 }
  ]);
  const injected = createEngine({ ...baseTopology, failures });
  injected.sendRequest("api");
  const injectedEvents = injected.stepUntil(100);
  assert.ok(
    injectedEvents.some(
      (e) => e.type === "reject" && e.reason === "packet_dropped" && e.nodeId === "db" && e.t === 25
    )
  );

  // With kill_node on api at t=0ms.
  const downed = createEngine({
    ...baseTopology,
    failures: createFailureController([{ type: "kill_node", nodeId: "api", startMs: 0, endMs: 10 }])
  });
  downed.sendRequest("api");
  const downEvents = downed.stepUntil(100);
  assert.ok(
    downEvents.some((e) => e.type === "reject" && e.reason === "node_down" && e.nodeId === "api")
  );
});
