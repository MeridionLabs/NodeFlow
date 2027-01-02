import test from "node:test";
import assert from "node:assert/strict";
import { meta, createRateLimiter } from "../../src/sim/components/rate-limiter.js";

test("rate-limiter exports required meta fields", () => {
  assert.equal(meta.id, "rate-limiter");
  assert.equal(typeof meta.params.capacity, "number");
  assert.equal(typeof meta.params.refillPerSec, "number");
  assert.equal(typeof meta.params.serviceTimeMs, "number");
});

test("allows bursts up to capacity and rejects overflow with rate_limited_429", () => {
  const limiter = createRateLimiter({ capacity: 3, refillPerSec: 1, serviceTimeMs: 2 });
  const outgoingEdges = [
    { id: "e1", targetNodeId: "api-1" },
    { edgeId: "e2", target: "api-2" }
  ];

  for (let i = 0; i < 3; i += 1) {
    const res = limiter.onRequest({ id: `req-${i}` }, { clockMs: 1000, outgoingEdges });
    assert.equal(res.status, "ok");
    assert.equal(res.serviceTimeMs, 2);
    assert.deepEqual(res.nextHops, [
      { targetNodeId: "api-1", edgeId: "e1" },
      { targetNodeId: "api-2", edgeId: "e2" }
    ]);
  }

  const rejected = limiter.onRequest({ id: "req-overflow" }, { clockMs: 1000, outgoingEdges });
  assert.equal(rejected.status, "failed");
  assert.equal(rejected.reason, "rate_limited_429");
  assert.equal(rejected.serviceTimeMs, 2);
  assert.deepEqual(rejected.nextHops, []);
});

test("refills tokens deterministically based on ctx.clockMs elapsed delta", () => {
  const limiter = createRateLimiter({ capacity: 2, refillPerSec: 2, serviceTimeMs: 1 });

  // Drain initial burst of 2 at t = 0
  assert.equal(limiter.onRequest({}, { clockMs: 0 }).status, "ok");
  assert.equal(limiter.onRequest({}, { clockMs: 0 }).status, "ok");
  assert.equal(limiter.onRequest({}, { clockMs: 0 }).status, "failed");

  // After 250ms at 2 tokens/sec -> 0.5 tokens (still < 1)
  const tooSoon = limiter.onRequest({}, { clockMs: 250 });
  assert.equal(tooSoon.status, "failed");
  assert.equal(tooSoon.reason, "rate_limited_429");

  // After another 250ms (t = 500ms) -> 1.0 token available
  const allowed = limiter.onRequest({}, { clockMs: 500 });
  assert.equal(allowed.status, "ok");

  // Immediately after at t = 500ms -> empty again
  assert.equal(limiter.onRequest({}, { clockMs: 500 }).status, "failed");

  // Long idle (t = 5000ms) caps refill at capacity (2 tokens)
  assert.equal(limiter.onRequest({}, { clockMs: 5000 }).status, "ok");
  assert.equal(limiter.onRequest({}, { clockMs: 5000 }).status, "ok");
  assert.equal(limiter.onRequest({}, { clockMs: 5000 }).status, "failed");
});

test("rejects requests when node is down", () => {
  const limiter = createRateLimiter({ capacity: 5, refillPerSec: 5, serviceTimeMs: 1 });
  const res = limiter.onRequest(
    {},
    { clockMs: 0, isDown: true, outgoingEdges: [{ id: "e1", targetNodeId: "api" }] }
  );
  assert.equal(res.status, "failed");
  assert.equal(res.reason, "node_down");
  assert.deepEqual(res.nextHops, []);
});
