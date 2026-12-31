import test from "node:test";
import assert from "node:assert/strict";
import { meta, createCache } from "../../src/sim/components/cache.js";

test("cache exports required meta fields", () => {
  assert.equal(meta.id, "cache");
  assert.equal(typeof meta.params.capacity, "number");
  assert.equal(typeof meta.params.ttlMs, "number");
  assert.ok(meta.params.policy === "LRU" || meta.params.policy === "FIFO");
  assert.equal(typeof meta.params.serviceTimeMs, "number");
});

test("short-circuits cache hits and forwards misses downstream", () => {
  const cache = createCache({ capacity: 10, ttlMs: 5000, policy: "LRU", serviceTimeMs: 2 });
  const outgoingEdges = [{ id: "e1", targetNodeId: "db-primary" }];

  // First request: miss -> forwarded downstream
  const miss = cache.onRequest({ key: "user:1" }, { clockMs: 100, outgoingEdges });
  assert.equal(miss.status, "ok");
  assert.equal(miss.cacheHit, false);
  assert.equal(miss.serviceTimeMs, 2);
  assert.deepEqual(miss.nextHops, [{ targetNodeId: "db-primary", edgeId: "e1" }]);

  // Second request: hit -> short-circuited
  const hit = cache.onRequest({ key: "user:1" }, { clockMs: 200, outgoingEdges });
  assert.equal(hit.status, "ok");
  assert.equal(hit.cacheHit, true);
  assert.equal(hit.serviceTimeMs, 2);
  assert.deepEqual(hit.nextHops, []);

  assert.deepEqual(cache.getStats(), {
    hits: 1,
    misses: 1,
    evictions: 0,
    size: 1,
    hitRatio: 0.5
  });
});

test("evicts least-recently-used key when at capacity under LRU policy", () => {
  const cache = createCache({ capacity: 2, ttlMs: 60000, policy: "LRU", serviceTimeMs: 1 });
  const outgoingEdges = [{ id: "e1", targetNodeId: "db" }];

  // Populate A and B
  cache.onRequest({ key: "A" }, { clockMs: 0, outgoingEdges });
  cache.onRequest({ key: "B" }, { clockMs: 10, outgoingEdges });

  // Access A so B becomes least-recently-used
  const hitA = cache.onRequest({ key: "A" }, { clockMs: 20, outgoingEdges });
  assert.equal(hitA.cacheHit, true);

  // Insert C -> should evict B, keeping A
  const missC = cache.onRequest({ key: "C" }, { clockMs: 30, outgoingEdges });
  assert.equal(missC.cacheHit, false);

  assert.equal(cache.onRequest({ key: "A" }, { clockMs: 40, outgoingEdges }).cacheHit, true);
  assert.equal(cache.onRequest({ key: "B" }, { clockMs: 50, outgoingEdges }).cacheHit, false);

  const stats = cache.getStats();
  assert.equal(stats.hits, 2);
  assert.equal(stats.misses, 4);
  assert.equal(stats.evictions, 2);
  assert.equal(stats.size, 2);
  assert.equal(stats.hitRatio, 2 / 6);
});

test("evicts oldest inserted key under FIFO policy", () => {
  const cache = createCache({ capacity: 2, ttlMs: 60000, policy: "FIFO", serviceTimeMs: 1 });

  cache.onRequest({ key: "A" }, { clockMs: 0 });
  cache.onRequest({ key: "B" }, { clockMs: 10 });
  // Accessing A does not refresh its position in FIFO
  assert.equal(cache.onRequest({ key: "A" }, { clockMs: 20 }).cacheHit, true);

  // Inserting C evicts A (first in)
  cache.onRequest({ key: "C" }, { clockMs: 30 });
  assert.equal(cache.onRequest({ key: "A" }, { clockMs: 40 }).cacheHit, false);
  assert.equal(cache.onRequest({ key: "B" }, { clockMs: 50 }).cacheHit, false);
});

test("expires entries after ttlMs based on ctx.clockMs", () => {
  const cache = createCache({ capacity: 5, ttlMs: 1000, policy: "LRU", serviceTimeMs: 1 });
  const outgoingEdges = [{ id: "e1", targetNodeId: "db" }];

  assert.equal(cache.onRequest({ key: "item" }, { clockMs: 1000, outgoingEdges }).cacheHit, false);
  assert.equal(cache.onRequest({ key: "item" }, { clockMs: 1999, outgoingEdges }).cacheHit, true);

  // At clockMs = 2000 (elapsed 1000ms === ttlMs), entry is expired -> miss
  const expired = cache.onRequest({ key: "item" }, { clockMs: 2000, outgoingEdges });
  assert.equal(expired.cacheHit, false);
  assert.deepEqual(expired.nextHops, [{ targetNodeId: "db", edgeId: "e1" }]);
});

test("respects ctx.isDown", () => {
  const cache = createCache({ capacity: 5, ttlMs: 1000, serviceTimeMs: 2 });
  const res = cache.onRequest(
    { key: "k" },
    { clockMs: 0, isDown: true, outgoingEdges: [{ id: "e1", targetNodeId: "db" }] }
  );
  assert.equal(res.status, "failed");
  assert.equal(res.reason, "node_down");
  assert.deepEqual(res.nextHops, []);
  assert.equal(cache.getStats().hits, 0);
  assert.equal(cache.getStats().misses, 0);
});
