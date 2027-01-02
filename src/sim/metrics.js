const DEFAULT_BUCKET_SIZE_MS = 1000;
const DEFAULT_MAX_BUCKETS = 60;

/**
 * Compute nearest-rank percentile from an ascending sorted array of finite numbers.
 * Returns 0 for an empty array.
 */
function percentileFromSorted(sorted, p) {
  if (sorted.length === 0) {
    return 0;
  }
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  const index = Math.max(0, Math.min(sorted.length - 1, rank));
  return sorted[index];
}

function normalizeClockMs(clockMs, fallback) {
  if (Number.isFinite(clockMs) && clockMs >= 0) {
    return clockMs;
  }
  return fallback;
}

/**
 * Create a pure, deterministic metrics collector for simulation runs.
 * Zero DOM or wall-clock dependencies; all timing comes from caller-provided `clockMs`.
 *
 * @param {object} [options]
 * @param {number} [options.bucketSizeMs=1000] Width of each rolling time-series bucket in ms.
 * @param {number} [options.maxBuckets=60] Maximum number of rolling buckets to retain.
 */
export function createMetricsCollector(options = {}) {
  const bucketSizeMs =
    Number.isFinite(options.bucketSizeMs) && options.bucketSizeMs > 0
      ? options.bucketSizeMs
      : DEFAULT_BUCKET_SIZE_MS;
  const maxBuckets =
    Number.isFinite(options.maxBuckets) && options.maxBuckets >= 1
      ? Math.floor(options.maxBuckets)
      : DEFAULT_MAX_BUCKETS;

  const latencies = [];
  const buckets = new Map();
  const failuresByReason = new Map();

  let successes = 0;
  let failures = 0;
  let cacheHits = 0;
  let cacheMisses = 0;
  let queueDepth = 0;
  let maxQueueDepth = 0;
  let minClockMs = Infinity;
  let maxClockMs = -Infinity;
  let lastClockMs = 0;
  let maxBucketIndex = -1;

  function touchClock(clockMs) {
    const t = normalizeClockMs(clockMs, lastClockMs);
    lastClockMs = t;
    if (t < minClockMs) {
      minClockMs = t;
    }
    if (t > maxClockMs) {
      maxClockMs = t;
    }
    return t;
  }

  function getOrCreateBucket(clockMs) {
    const bucketIndex = Math.floor(clockMs / bucketSizeMs);
    if (bucketIndex > maxBucketIndex) {
      maxBucketIndex = bucketIndex;
      const minKeepIndex = maxBucketIndex - maxBuckets + 1;
      for (const key of buckets.keys()) {
        if (key < minKeepIndex) {
          buckets.delete(key);
        }
      }
    }

    let bucket = buckets.get(bucketIndex);
    if (!bucket) {
      if (bucketIndex < maxBucketIndex - maxBuckets + 1) {
        return null;
      }
      bucket = {
        bucketStartMs: bucketIndex * bucketSizeMs,
        successes: 0,
        failures: 0,
        latencies: [],
        queueDepth
      };
      buckets.set(bucketIndex, bucket);
    }
    return bucket;
  }

  function recordSuccess(latencyMs, clockMs) {
    if (!Number.isFinite(latencyMs) || latencyMs < 0) {
      return;
    }
    const t = touchClock(clockMs);
    successes += 1;
    latencies.push(latencyMs);

    const bucket = getOrCreateBucket(t);
    if (bucket) {
      bucket.successes += 1;
      bucket.latencies.push(latencyMs);
      bucket.queueDepth = queueDepth;
    }
  }

  function recordFailure(reason, clockMs) {
    const t = touchClock(clockMs);
    failures += 1;
    const key = typeof reason === "string" && reason.length > 0 ? reason : "unknown";
    failuresByReason.set(key, (failuresByReason.get(key) ?? 0) + 1);

    const bucket = getOrCreateBucket(t);
    if (bucket) {
      bucket.failures += 1;
      bucket.queueDepth = queueDepth;
    }
  }

  function recordCacheAccess(hit) {
    if (hit) {
      cacheHits += 1;
    } else {
      cacheMisses += 1;
    }
  }

  function recordQueueDepth(depth, clockMs) {
    if (!Number.isFinite(depth) || depth < 0) {
      return;
    }
    queueDepth = depth;
    if (depth > maxQueueDepth) {
      maxQueueDepth = depth;
    }
    if (clockMs !== undefined) {
      const t = touchClock(clockMs);
      const bucket = getOrCreateBucket(t);
      if (bucket) {
        bucket.queueDepth = depth;
      }
    }
  }

  function buildRollingBuckets() {
    if (maxBucketIndex < 0) {
      return [];
    }
    const bucketSeconds = bucketSizeMs / 1000;
    const minPresentIndex = Math.min(...buckets.keys());
    const startIndex = Math.max(minPresentIndex, maxBucketIndex - maxBuckets + 1);
    const result = [];

    for (let idx = startIndex; idx <= maxBucketIndex; idx += 1) {
      const raw = buckets.get(idx);
      if (!raw) {
        result.push({
          bucketStartMs: idx * bucketSizeMs,
          count: 0,
          successes: 0,
          failures: 0,
          rps: 0,
          errorRate: 0,
          p50Ms: 0,
          p95Ms: 0,
          p99Ms: 0,
          queueDepth: 0
        });
        continue;
      }
      const count = raw.successes + raw.failures;
      const sorted = raw.latencies.slice().sort((a, b) => a - b);
      result.push({
        bucketStartMs: raw.bucketStartMs,
        count,
        successes: raw.successes,
        failures: raw.failures,
        rps: count / bucketSeconds,
        errorRate: count === 0 ? 0 : raw.failures / count,
        p50Ms: percentileFromSorted(sorted, 50),
        p95Ms: percentileFromSorted(sorted, 95),
        p99Ms: percentileFromSorted(sorted, 99),
        queueDepth: raw.queueDepth
      });
    }
    return result;
  }

  function getSnapshot() {
    const totalRequests = successes + failures;
    const sorted = latencies.slice().sort((a, b) => a - b);
    const spanMs = totalRequests === 0 ? 0 : Math.max(maxClockMs - minClockMs, bucketSizeMs);
    const rps = totalRequests === 0 ? 0 : totalRequests / (spanMs / 1000);
    const errorRate = totalRequests === 0 ? 0 : failures / totalRequests;
    const cacheTotal = cacheHits + cacheMisses;
    const cacheHitRatio = cacheTotal === 0 ? 0 : cacheHits / cacheTotal;

    const rollingBuckets = buildRollingBuckets();
    const series = {
      rps: rollingBuckets.map((b) => b.rps),
      p50Ms: rollingBuckets.map((b) => b.p50Ms),
      p95Ms: rollingBuckets.map((b) => b.p95Ms),
      p99Ms: rollingBuckets.map((b) => b.p99Ms),
      errorRate: rollingBuckets.map((b) => b.errorRate),
      queueDepth: rollingBuckets.map((b) => b.queueDepth)
    };

    return {
      totalRequests,
      successes,
      failures,
      p50Ms: percentileFromSorted(sorted, 50),
      p95Ms: percentileFromSorted(sorted, 95),
      p99Ms: percentileFromSorted(sorted, 99),
      rps,
      errorRate,
      cacheHits,
      cacheMisses,
      cacheHitRatio,
      queueDepth,
      maxQueueDepth,
      failuresByReason: Object.fromEntries(failuresByReason),
      buckets: rollingBuckets,
      series
    };
  }

  return {
    recordSuccess,
    recordFailure,
    recordCacheAccess,
    recordQueueDepth,
    getSnapshot
  };
}
