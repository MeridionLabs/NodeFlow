export const meta = {
  id: "cdn",
  title: "Edge CDN",
  category: "traffic",
  params: {
    edgeLatencyMs: 5,
    ttlMs: 300000,
    capacity: 500
  }
};

const READ_METHODS = new Set(["GET", "HEAD"]);

function toNonNegative(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, number) : fallback;
}

function resolveRequestKey(req) {
  return req?.key ?? req?.cacheKey ?? req?.path ?? req?.url ?? req?.id ?? "default";
}

function resolveNextHops(ctx) {
  return Array.isArray(ctx.outgoingEdges)
    ? ctx.outgoingEdges.map((edge) => ({
        targetNodeId: edge.targetNodeId ?? edge.target,
        edgeId: edge.edgeId ?? edge.id
      }))
    : [];
}

/**
 * Creates a deterministic Edge CDN simulation component with a bounded edge
 * cache and TTL-based expiration.
 *
 * Static/cacheable read requests are served from the edge cache at
 * `edgeLatencyMs`; misses and non-cacheable writes are forwarded to origin via
 * `ctx.outgoingEdges`.
 *
 * @param {object} [params]
 * @param {number} [params.edgeLatencyMs] Latency applied at the edge in ms.
 * @param {number} [params.ttlMs] Time-to-live for cached entries in ms (0 disables expiration).
 * @param {number} [params.capacity] Maximum number of entries held at the edge.
 */
export function createCdn(params = {}) {
  const edgeLatencyMs = toNonNegative(params.edgeLatencyMs, meta.params.edgeLatencyMs);
  const ttlMs = toNonNegative(params.ttlMs, meta.params.ttlMs);
  const capacity = Math.floor(toNonNegative(params.capacity, meta.params.capacity));

  const cache = new Map();
  let edgeHits = 0;
  let originPulls = 0;

  function remember(key, clockMs) {
    if (capacity === 0) {
      return;
    }

    if (cache.has(key)) {
      cache.delete(key);
    } else if (cache.size >= capacity) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }

    cache.set(key, { storedAtMs: clockMs });
  }

  return {
    onRequest(req, ctx = {}) {
      if (ctx.isDown) {
        return {
          status: "failed",
          reason: "node_down",
          serviceTimeMs: edgeLatencyMs,
          nextHops: []
        };
      }

      const clockMs = Number.isFinite(ctx.clockMs) ? ctx.clockMs : 0;
      const method = String(req?.method ?? "GET").toUpperCase();
      const isCacheableRead = READ_METHODS.has(method) && req?.cacheable !== false;
      const nextHops = resolveNextHops(ctx);

      if (!isCacheableRead) {
        // Writes and explicitly non-cacheable requests always go to origin,
        // but they are not cache misses and do not affect offload stats.
        return {
          status: "ok",
          cacheHit: false,
          serviceTimeMs: edgeLatencyMs,
          nextHops
        };
      }

      const key = resolveRequestKey(req);
      const existing = cache.get(key);

      if (existing) {
        const isExpired = ttlMs > 0 && clockMs - existing.storedAtMs >= ttlMs;

        if (!isExpired) {
          edgeHits += 1;
          return {
            status: "ok",
            cacheHit: true,
            serviceTimeMs: edgeLatencyMs,
            nextHops: []
          };
        }

        cache.delete(key);
      }

      originPulls += 1;
      remember(key, clockMs);

      return {
        status: "ok",
        cacheHit: false,
        serviceTimeMs: edgeLatencyMs,
        nextHops
      };
    },

    getStats() {
      const totalLookups = edgeHits + originPulls;
      return {
        edgeHits,
        originPulls,
        offloadRatio: totalLookups === 0 ? 0 : edgeHits / totalLookups
      };
    }
  };
}

// Alias for callers that prefer the all-caps acronym in the factory name.
export const createCDN = createCdn;
