import test from "node:test";
import assert from "node:assert/strict";
import { createMetricsCollector } from "../src/sim/metrics.js";

test("empty collector returns safe zero defaults without NaN", () => {
  const collector = createMetricsCollector();
  const snap = collector.getSnapshot();

  assert.equal(snap.totalRequests, 0);
  assert.equal(snap.successes, 0);
  assert.equal(snap.failures, 0);
  assert.equal(snap.p50Ms, 0);
  assert.equal(snap.p95Ms, 0);
  assert.equal(snap.p99Ms, 0);
  assert.equal(snap.rps, 0);
  assert.equal(snap.errorRate, 0);
  assert.equal(snap.cacheHits, 0);
  assert.equal(snap.cacheMisses, 0);
  assert.equal(snap.cacheHitRatio, 0);
  assert.equal(snap.queueDepth, 0);
  assert.equal(snap.maxQueueDepth, 0);
  assert.deepEqual(snap.failuresByReason, {});
  assert.deepEqual(snap.buckets, []);
  assert.deepEqual(snap.series, {
    rps: [],
    p50Ms: [],
    p95Ms: [],
    p99Ms: [],
    errorRate: [],
    queueDepth: []
  });

  for (const key of ["p50Ms", "p95Ms", "p99Ms", "rps", "errorRate", "cacheHitRatio"]) {
    assert.equal(Number.isNaN(snap[key]), false);
  }
});

test("percentiles match nearest-rank sorted sample expectations", () => {
  const collector = createMetricsCollector();

  // Example from docs/simulation-math.md: 900x50ms, 80x100ms, 19x300ms, 1x1000ms
  const samples = [...Array(900).fill(50), ...Array(80).fill(100), ...Array(19).fill(300), 1000];
  // Feed in deterministic non-sorted order
  for (let i = samples.length - 1; i >= 0; i -= 1) {
    collector.recordSuccess(samples[i], i * 10);
  }

  const snap = collector.getSnapshot();
  assert.equal(snap.successes, 1000);
  assert.equal(snap.p50Ms, 50);
  assert.equal(snap.p95Ms, 100);
  assert.equal(snap.p99Ms, 300);
});

test("computes rps, errorRate, failuresByReason, and cacheHitRatio accurately", () => {
  const collector = createMetricsCollector({ bucketSizeMs: 1000 });

  // 6 successes and 4 failures over 10,000 ms (0..10000) => 10 requests / 10s = 1 rps
  for (let i = 0; i < 6; i += 1) {
    collector.recordSuccess(10 + i, i * 1000);
  }
  collector.recordFailure("queue_overflow", 6000);
  collector.recordFailure("queue_overflow", 7000);
  collector.recordFailure("rate_limited_429", 8000);
  collector.recordFailure("node_down", 10000);

  collector.recordCacheAccess(true);
  collector.recordCacheAccess(true);
  collector.recordCacheAccess(true);
  collector.recordCacheAccess(false);

  const snap = collector.getSnapshot();
  assert.equal(snap.totalRequests, 10);
  assert.equal(snap.successes, 6);
  assert.equal(snap.failures, 4);
  assert.equal(snap.rps, 1);
  assert.equal(snap.errorRate, 0.4);
  assert.deepEqual(snap.failuresByReason, {
    queue_overflow: 2,
    rate_limited_429: 1,
    node_down: 1
  });
  assert.equal(snap.cacheHits, 3);
  assert.equal(snap.cacheMisses, 1);
  assert.equal(snap.cacheHitRatio, 0.75);
});

test("maintains rolling time-series buckets and sparkline series capped at maxBuckets", () => {
  const collector = createMetricsCollector({ bucketSizeMs: 1000, maxBuckets: 3 });

  collector.recordSuccess(20, 0);
  collector.recordSuccess(40, 1000);
  collector.recordFailure("timeout", 2000);
  collector.recordSuccess(60, 4000);
  collector.recordQueueDepth(5, 4000);

  const snap = collector.getSnapshot();
  assert.equal(snap.buckets.length, 3);
  assert.deepEqual(
    snap.buckets.map((b) => b.bucketStartMs),
    [2000, 3000, 4000]
  );
  assert.deepEqual(snap.series.rps, [1, 0, 1]);
  assert.deepEqual(snap.series.errorRate, [1, 0, 0]);
  assert.deepEqual(snap.series.p50Ms, [0, 0, 60]);
  assert.deepEqual(snap.series.queueDepth, [0, 0, 5]);
  assert.equal(snap.queueDepth, 5);
  assert.equal(snap.maxQueueDepth, 5);
});

test("ignores invalid non-finite or negative latencies without producing NaN", () => {
  const collector = createMetricsCollector();
  collector.recordSuccess(NaN, 100);
  collector.recordSuccess(-5, 200);
  collector.recordSuccess(Infinity, 300);

  const snap = collector.getSnapshot();
  assert.equal(snap.totalRequests, 0);
  assert.equal(snap.p50Ms, 0);
  assert.equal(snap.p95Ms, 0);
  assert.equal(snap.p99Ms, 0);
  assert.equal(snap.rps, 0);
});
