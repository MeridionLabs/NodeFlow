import test from "node:test";
import assert from "node:assert/strict";
import { createCircuitBreaker, meta } from "../../src/sim/components/circuit-breaker.js";

const outgoingEdges = [
  { id: "e1", targetNodeId: "api" },
  { edgeId: "e2", target: "mirror" }
];
const FAST_FAIL = { status: "failed", reason: "circuit_open", serviceTimeMs: 0, nextHops: [] };

function send(breaker, clockMs) {
  return breaker.onRequest({}, { clockMs, outgoingEdges });
}

/** Breaker that opened at clockMs = 100 after two failures. */
function openBreaker(params = {}) {
  const breaker = createCircuitBreaker({ failureThreshold: 2, cooldownMs: 1000, ...params });
  for (const clockMs of [50, 100]) {
    send(breaker, clockMs);
    breaker.recordOutcome(false, clockMs);
  }
  assert.equal(breaker.getStats().state, "open");
  return breaker;
}

test("circuit breaker exports required meta fields", () => {
  assert.equal(meta.id, "circuit-breaker");
  assert.equal(meta.title, "Circuit Breaker");
  assert.equal(meta.category, "resilience");
  assert.equal(meta.params.failureThreshold, 5);
  assert.equal(meta.params.cooldownMs, 10000);
  assert.equal(meta.params.halfOpenMaxProbes, 1);
});

test("forwards requests while closed", () => {
  const breaker = createCircuitBreaker({ serviceTimeMs: 2 });
  assert.deepEqual(send(breaker, 0), {
    status: "ok",
    serviceTimeMs: 2,
    nextHops: [
      { targetNodeId: "api", edgeId: "e1" },
      { targetNodeId: "mirror", edgeId: "e2" }
    ]
  });
  assert.deepEqual(breaker.onRequest({}).nextHops, []);
  assert.equal(breaker.getStats().forwarded, 2);
});

test("opens after failureThreshold failures in a row and fast-fails", () => {
  const breaker = createCircuitBreaker({ failureThreshold: 3 });
  assert.equal(breaker.recordOutcome(false, 10), "closed");
  assert.equal(breaker.recordOutcome(false, 20), "closed");
  assert.equal(breaker.recordOutcome(false, 30), "open");

  assert.deepEqual(send(breaker, 40), FAST_FAIL);
  assert.deepEqual(send(breaker, 50), FAST_FAIL);
  assert.deepEqual(breaker.getStats(), {
    state: "open",
    consecutiveFailures: 3,
    openedAtMs: 30,
    timesOpened: 1,
    forwarded: 0,
    fastFailed: 2
  });
});

test("a success resets the failure count while closed", () => {
  const breaker = createCircuitBreaker({ failureThreshold: 2 });
  breaker.recordOutcome(false, 10);
  breaker.recordOutcome(true, 20);
  assert.equal(breaker.recordOutcome(false, 30), "closed");
  assert.equal(breaker.recordOutcome(false, 40), "open");
});

test("moves to half-open exactly when the cooldown has passed", () => {
  const breaker = openBreaker();
  assert.deepEqual(send(breaker, 1099), FAST_FAIL);
  assert.equal(breaker.getStats().state, "open");

  assert.equal(send(breaker, 1100).status, "ok");
  assert.equal(breaker.getStats().state, "half-open");
});

test("limits probes while half-open", () => {
  const breaker = openBreaker({ halfOpenMaxProbes: 2 });
  assert.equal(send(breaker, 1100).status, "ok");
  assert.equal(send(breaker, 1101).status, "ok");
  assert.deepEqual(send(breaker, 1102), FAST_FAIL);
  assert.equal(breaker.getStats().fastFailed, 1);
});

test("closes when a probe succeeds", () => {
  const breaker = openBreaker();
  send(breaker, 1100);
  assert.equal(breaker.recordOutcome(true, 1150), "closed");

  const stats = breaker.getStats();
  assert.equal(stats.consecutiveFailures, 0);
  assert.equal(stats.openedAtMs, null);
  assert.equal(send(breaker, 1160).status, "ok");
  // The full threshold applies again after closing.
  assert.equal(breaker.recordOutcome(false, 1170), "closed");
});

test("opens again when a probe fails and restarts the cooldown", () => {
  const breaker = openBreaker();
  send(breaker, 1100);
  assert.equal(breaker.recordOutcome(false, 1200), "open");
  assert.equal(breaker.getStats().timesOpened, 2);
  assert.equal(breaker.getStats().openedAtMs, 1200);

  assert.deepEqual(send(breaker, 2199), FAST_FAIL);
  assert.equal(send(breaker, 2200).status, "ok");
});

test("ignores late results from before the circuit opened", () => {
  const breaker = openBreaker();
  assert.equal(breaker.recordOutcome(true, 150), "open");
  assert.equal(breaker.recordOutcome(false, 160), "open");
  assert.equal(breaker.getStats().openedAtMs, 100);
});

test("allows new probes when a probe result never arrives", () => {
  const breaker = openBreaker();
  assert.equal(send(breaker, 1100).status, "ok");
  assert.deepEqual(send(breaker, 2099), FAST_FAIL);
  assert.equal(send(breaker, 2100).status, "ok");
  assert.equal(breaker.getStats().state, "half-open");
});

test("respects ctx.isDown without changing state", () => {
  const breaker = createCircuitBreaker();
  const result = breaker.onRequest({}, { clockMs: 0, isDown: true, outgoingEdges });
  assert.equal(result.status, "failed");
  assert.equal(result.reason, "node_down");
  assert.deepEqual(result.nextHops, []);
  assert.equal(breaker.getStats().forwarded, 0);
  assert.equal(breaker.getStats().state, "closed");
});

test("the same calls always produce the same results", () => {
  function run() {
    const breaker = createCircuitBreaker({ failureThreshold: 2, cooldownMs: 30 });
    return Array.from({ length: 40 }, (_, i) => {
      const result = send(breaker, i * 10);
      if (result.status === "ok") breaker.recordOutcome(i > 20, i * 10 + 5);
      return [result.status, breaker.getStats()];
    });
  }
  assert.deepEqual(run(), run());
  assert.equal(run().at(-1)[1].state, "closed");
});
