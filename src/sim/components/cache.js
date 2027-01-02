export const meta = {
  id: "cache",
  title: "Cache",
  category: "caching",
  params: {
    capacity: 1000,
    ttlMs: 60000,
    policy: "LRU",
    serviceTimeMs: 2
  }
};

/**
 * Creates a deterministic Cache simulation component with LRU/FIFO eviction and TTL expiration.
 *
 * @param {object} [params]
 * @param {number} [params.capacity] Maximum number of cached keys.
 * @param {number} [params.ttlMs] Time-to-live for cached entries in ms (0 disables expiration).
 * @param {"LRU"|"FIFO"} [params.policy] Eviction policy when at capacity.
 * @param {number} [params.serviceTimeMs] Cache lookup latency in ms.
 */
export function createCache(params = {}) {
  const capacity = Math.max(0, Number(params.capacity ?? meta.params.capacity));
  const ttlMs = Math.max(0, Number(params.ttlMs ?? meta.params.ttlMs));
  const policy = params.policy === "FIFO" ? "FIFO" : "LRU";
  const serviceTimeMs = Math.max(0, Number(params.serviceTimeMs ?? meta.params.serviceTimeMs));

  const store = new Map();
  let hits = 0;
  let misses = 0;
  let evictions = 0;

  return {
    onRequest(req, ctx = {}) {
      if (ctx.isDown) {
        return {
          status: "failed",
          reason: "node_down",
          serviceTimeMs,
          nextHops: []
        };
      }

      const clockMs = Number.isFinite(ctx.clockMs) ? ctx.clockMs : 0;
      const key = req?.key ?? req?.cacheKey ?? req?.path ?? req?.url ?? req?.id ?? "default";

      if (store.has(key)) {
        const entry = store.get(key);
        const isExpired = ttlMs > 0 && clockMs - entry.storedAtMs >= ttlMs;

        if (isExpired) {
          store.delete(key);
        } else {
          hits += 1;
          if (policy === "LRU") {
            store.delete(key);
            store.set(key, entry);
          }
          return {
            status: "ok",
            cacheHit: true,
            serviceTimeMs,
            nextHops: []
          };
        }
      }

      misses += 1;

      if (capacity > 0) {
        if (store.size >= capacity) {
          const oldestKey = store.keys().next().value;
          store.delete(oldestKey);
          evictions += 1;
        }
        store.set(key, { storedAtMs: clockMs });
      }

      const nextHops = Array.isArray(ctx.outgoingEdges)
        ? ctx.outgoingEdges.map((edge) => ({
            targetNodeId: edge.targetNodeId ?? edge.target,
            edgeId: edge.edgeId ?? edge.id
          }))
        : [];

      return {
        status: "ok",
        cacheHit: false,
        serviceTimeMs,
        nextHops
      };
    },

    getStats() {
      const total = hits + misses;
      return {
        hits,
        misses,
        evictions,
        size: store.size,
        hitRatio: total === 0 ? 0 : hits / total
      };
    }
  };
}
