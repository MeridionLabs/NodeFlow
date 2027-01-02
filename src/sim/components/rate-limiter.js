export const meta = {
  id: "rate-limiter",
  title: "Rate Limiter",
  category: "rate-limiting",
  params: {
    capacity: 10,
    refillPerSec: 5,
    serviceTimeMs: 1
  }
};

/**
 * Creates a deterministic Token Bucket Rate Limiter simulation component.
 *
 * @param {object} [params]
 * @param {number} [params.capacity] Maximum burst size (bucket capacity in tokens).
 * @param {number} [params.refillPerSec] Steady token refill rate per second.
 * @param {number} [params.serviceTimeMs] Processing latency per request in ms.
 */
export function createRateLimiter(params = {}) {
  const capacity = Math.max(0, Number(params.capacity ?? meta.params.capacity));
  const refillPerSec = Math.max(0, Number(params.refillPerSec ?? meta.params.refillPerSec));
  const serviceTimeMs = Math.max(0, Number(params.serviceTimeMs ?? meta.params.serviceTimeMs));

  let tokens = capacity;
  let lastRefillMs = null;

  return {
    onRequest(_req, ctx = {}) {
      if (ctx.isDown) {
        return {
          status: "failed",
          reason: "node_down",
          serviceTimeMs,
          nextHops: []
        };
      }

      const clockMs = Number.isFinite(ctx.clockMs) ? ctx.clockMs : 0;

      if (lastRefillMs === null) {
        lastRefillMs = clockMs;
      } else if (clockMs > lastRefillMs) {
        const elapsedSec = (clockMs - lastRefillMs) / 1000;
        tokens = Math.min(capacity, tokens + elapsedSec * refillPerSec);
        lastRefillMs = clockMs;
      }

      if (tokens < 1) {
        return {
          status: "failed",
          reason: "rate_limited_429",
          serviceTimeMs,
          nextHops: []
        };
      }

      tokens -= 1;

      const nextHops = Array.isArray(ctx.outgoingEdges)
        ? ctx.outgoingEdges.map((edge) => ({
            targetNodeId: edge.targetNodeId ?? edge.target,
            edgeId: edge.edgeId ?? edge.id
          }))
        : [];

      return {
        status: "ok",
        serviceTimeMs,
        nextHops
      };
    }
  };
}
