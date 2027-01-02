import test from "node:test";
import assert from "node:assert/strict";
import { meta, createCdn, createCDN } from "../../src/sim/components/cdn.js";

test("cdn exports required meta fields", () => {
  assert.equal(meta.id, "cdn");
  assert.equal(meta.category, "traffic");
  assert.equal(meta.params.edgeLatencyMs, 5);
  assert.equal(meta.params.ttlMs, 300000);
  assert.equal(meta.params.capacity, 500);
  assert.equal(createCDN, createCdn);
});

test("serves cacheable hits at the edge and forwards misses to origin", () => {
  const cdn = createCdn({ edgeLatencyMs: 5, ttlMs: 300000, capacity: 10 });
  const outgoingEdges = [{ id: "e1", targetNodeId: "origin" }];

  const miss = cdn.onRequest({ method: "GET", path: "/app.js" }, { clockMs: 100, outgoingEdges });
  assert.equal(miss.status, "ok");
  assert.equal(miss.cacheHit, false);
  assert.equal(miss.serviceTimeMs, 5);
  assert.deepEqual(miss.nextHops, [{ targetNodeId: "origin", edgeId: "e1" }]);

  const hit = cdn.onRequest({ method: "get", path: "/app.js" }, { clockMs: 200, outgoingEdges });
  assert.equal(hit.status, "ok");
  assert.equal(hit.cacheHit, true);
  assert.equal(hit.serviceTimeMs, 5);
  assert.deepEqual(hit.nextHops, []);

  assert.deepEqual(cdn.getStats(), {
    edgeHits: 1,
    originPulls: 1,
    offloadRatio: 0.5
  });
});

test("expires cached entries deterministically using ctx.clockMs and ttlMs", () => {
  const cdn = createCdn({ edgeLatencyMs: 3, ttlMs: 1000, capacity: 5 });
  const outgoingEdges = [{ id: "e1", targetNodeId: "origin" }];

  assert.equal(
    cdn.onRequest({ method: "GET", path: "/style.css" }, { clockMs: 1000, outgoingEdges }).cacheHit,
    false
  );
  assert.equal(
    cdn.onRequest({ method: "GET", path: "/style.css" }, { clockMs: 1999, outgoingEdges }).cacheHit,
    true
  );

  // At exactly ttlMs after the cached fetch, the entry is expired.
  const expired = cdn.onRequest(
    { method: "GET", path: "/style.css" },
    { clockMs: 2000, outgoingEdges }
  );
  assert.equal(expired.cacheHit, false);
  assert.equal(expired.serviceTimeMs, 3);
  assert.deepEqual(expired.nextHops, [{ targetNodeId: "origin", edgeId: "e1" }]);

  assert.deepEqual(cdn.getStats(), {
    edgeHits: 1,
    originPulls: 2,
    offloadRatio: 1 / 3
  });
});

test("forwards non-cacheable writes without caching or counting them as origin pulls", () => {
  const cdn = createCdn({ edgeLatencyMs: 4, ttlMs: 60000, capacity: 10 });
  const outgoingEdges = [
    { id: "e1", targetNodeId: "origin-1" },
    { edgeId: "e2", target: "origin-2" }
  ];

  const write = cdn.onRequest(
    { method: "POST", path: "/api/orders" },
    { clockMs: 100, outgoingEdges }
  );
  assert.equal(write.status, "ok");
  assert.equal(write.cacheHit, false);
  assert.equal(write.serviceTimeMs, 4);
  assert.deepEqual(write.nextHops, [
    { targetNodeId: "origin-1", edgeId: "e1" },
    { targetNodeId: "origin-2", edgeId: "e2" }
  ]);

  const readAfterWrite = cdn.onRequest(
    { method: "GET", path: "/api/orders" },
    { clockMs: 200, outgoingEdges }
  );
  assert.equal(readAfterWrite.cacheHit, false);

  assert.deepEqual(cdn.getStats(), {
    edgeHits: 0,
    originPulls: 1,
    offloadRatio: 0
  });
});

test("can bypass caching when a read request is marked non-cacheable", () => {
  const cdn = createCdn({ capacity: 10 });
  const outgoingEdges = [{ id: "e1", targetNodeId: "origin" }];

  cdn.onRequest(
    { method: "GET", path: "/private", cacheable: false },
    { clockMs: 0, outgoingEdges }
  );
  const second = cdn.onRequest(
    { method: "GET", path: "/private", cacheable: false },
    { clockMs: 10, outgoingEdges }
  );

  assert.equal(second.cacheHit, false);
  assert.deepEqual(second.nextHops, [{ targetNodeId: "origin", edgeId: "e1" }]);
  assert.deepEqual(cdn.getStats(), {
    edgeHits: 0,
    originPulls: 0,
    offloadRatio: 0
  });
});

test("evicts the oldest cached entry when capacity is reached", () => {
  const cdn = createCdn({ capacity: 2, ttlMs: 60000 });
  const outgoingEdges = [{ id: "e1", targetNodeId: "origin" }];

  cdn.onRequest({ path: "/a" }, { clockMs: 0, outgoingEdges });
  cdn.onRequest({ path: "/b" }, { clockMs: 10, outgoingEdges });

  // /c evicts /a, the oldest entry.
  cdn.onRequest({ path: "/c" }, { clockMs: 20, outgoingEdges });
  assert.equal(cdn.onRequest({ path: "/b" }, { clockMs: 30, outgoingEdges }).cacheHit, true);
  assert.equal(cdn.onRequest({ path: "/c" }, { clockMs: 40, outgoingEdges }).cacheHit, true);
  assert.equal(cdn.onRequest({ path: "/a" }, { clockMs: 50, outgoingEdges }).cacheHit, false);
  assert.equal(cdn.onRequest({ path: "/b" }, { clockMs: 60, outgoingEdges }).cacheHit, false);

  assert.deepEqual(cdn.getStats(), {
    edgeHits: 2,
    originPulls: 5,
    offloadRatio: 2 / 7
  });
});

test("respects ctx.isDown", () => {
  const cdn = createCdn({ edgeLatencyMs: 5 });
  const res = cdn.onRequest(
    { path: "/app.js" },
    { clockMs: 0, isDown: true, outgoingEdges: [{ id: "e1", targetNodeId: "origin" }] }
  );

  assert.equal(res.status, "failed");
  assert.equal(res.reason, "node_down");
  assert.equal(res.serviceTimeMs, 5);
  assert.deepEqual(res.nextHops, []);
  assert.deepEqual(cdn.getStats(), {
    edgeHits: 0,
    originPulls: 0,
    offloadRatio: 0
  });
});

test("does not store entries when capacity is zero", () => {
  const cdn = createCdn({ capacity: 0 });
  const outgoingEdges = [{ id: "e1", targetNodeId: "origin" }];

  assert.equal(cdn.onRequest({ path: "/a" }, { clockMs: 0, outgoingEdges }).cacheHit, false);
  assert.equal(cdn.onRequest({ path: "/a" }, { clockMs: 1, outgoingEdges }).cacheHit, false);
  assert.deepEqual(cdn.getStats(), {
    edgeHits: 0,
    originPulls: 2,
    offloadRatio: 0
  });
});
