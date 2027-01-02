export const meta = {
  id: "queue",
  title: "Message Queue",
  category: "messaging",
  params: {
    maxDepth: 100,
    processTimeMs: 10,
    maxRetries: 3,
    failureRate: 0,
    dlqEdgeId: null
  }
};

function toNonNegative(value, fallback) {
  const number = Number(value ?? fallback);
  return Number.isFinite(number) ? Math.max(0, number) : fallback;
}

/** Read a field from the request, or from the payload the engine wraps it in. */
function readField(req, name) {
  return req?.[name] ?? req?.payload?.[name];
}

/**
 * Creates a deterministic Message Queue simulation component.
 *
 * One consumer works through the backlog in order and spends `processTimeMs` on every
 * attempt. A message that still fails after `maxRetries` retries goes to the dead-letter
 * queue (DLQ). `serviceTimeMs` is the time from arrival until the message leaves the queue,
 * so it includes the wait behind earlier messages.
 *
 * An attempt fails when the message has `poison: true`, when its number is within the
 * message's `failAttempts`, or with probability `failureRate` drawn from `ctx.rng()`.
 *
 * In the engine, give the node a `concurrency` above `maxDepth`. The backlog then builds up
 * here instead of in the engine's own per-node queue.
 *
 * @param {object} [params]
 * @param {number} [params.maxDepth] Maximum messages waiting or being processed.
 * @param {number} [params.processTimeMs] Time the consumer spends on one attempt in ms.
 * @param {number} [params.maxRetries] Retries allowed after the first failed attempt.
 * @param {number} [params.failureRate] Chance from 0 to 1 that an attempt fails.
 * @param {string|null} [params.dlqEdgeId] Outgoing edge that receives dead-lettered messages.
 */
export function createQueue(params = {}) {
  const maxDepth = Math.floor(toNonNegative(params.maxDepth, meta.params.maxDepth));
  const processTimeMs = toNonNegative(params.processTimeMs, meta.params.processTimeMs);
  const maxRetries = Math.floor(toNonNegative(params.maxRetries, meta.params.maxRetries));
  const failureRate = Math.min(1, toNonNegative(params.failureRate, meta.params.failureRate));
  const dlqEdgeId = params.dlqEdgeId ?? meta.params.dlqEdgeId;

  // Accepted messages that have not left the queue yet, ordered by finish time.
  const backlog = [];
  let nowMs = 0;
  let busyUntilMs = 0;
  let enqueued = 0;
  let dequeued = 0;
  let dlqCount = 0;
  let retries = 0;
  let overflowed = 0;
  let totalLagMs = 0;

  function advance(clockMs) {
    if (Number.isFinite(clockMs) && clockMs > nowMs) {
      nowMs = clockMs;
    }
    while (backlog.length > 0 && backlog[0].finishAtMs <= nowMs) {
      if (backlog.shift().dead) {
        dlqCount += 1;
      } else {
        dequeued += 1;
      }
    }
  }

  function attemptFails(req, attempt, rng) {
    if (readField(req, "poison") === true) {
      return true;
    }
    if (attempt <= toNonNegative(readField(req, "failAttempts"), 0)) {
      return true;
    }
    return failureRate > 0 && typeof rng === "function" && rng() < failureRate;
  }

  function resolveHops(ctx, dead) {
    const edges = Array.isArray(ctx.outgoingEdges) ? ctx.outgoingEdges : [];
    return edges
      .map((edge) => ({
        targetNodeId: edge.targetNodeId ?? edge.target,
        edgeId: edge.edgeId ?? edge.id
      }))
      .filter((hop) => (dlqEdgeId !== null && hop.edgeId === dlqEdgeId) === dead);
  }

  return {
    onRequest(req, ctx = {}) {
      if (ctx.isDown) {
        return { status: "failed", reason: "node_down", serviceTimeMs: 0, nextHops: [] };
      }

      advance(ctx.clockMs);

      if (backlog.length >= maxDepth) {
        overflowed += 1;
        return { status: "failed", reason: "queue_overflow", serviceTimeMs: 0, nextHops: [] };
      }

      let attempts = 1;
      let dead = false;
      while (attemptFails(req, attempts, ctx.rng)) {
        if (attempts > maxRetries) {
          dead = true;
          break;
        }
        attempts += 1;
      }

      const startAtMs = Math.max(nowMs, busyUntilMs);
      const lagMs = startAtMs - nowMs;
      busyUntilMs = startAtMs + attempts * processTimeMs;
      backlog.push({ finishAtMs: busyUntilMs, dead });
      enqueued += 1;
      retries += attempts - 1;
      totalLagMs += lagMs;

      const result = {
        status: dead ? "failed" : "ok",
        serviceTimeMs: busyUntilMs - nowMs,
        attempts,
        lagMs,
        nextHops: resolveHops(ctx, dead)
      };
      if (dead) {
        result.reason = "max_retries_exceeded";
      }
      return result;
    },

    /**
     * Counters at `clockMs`, or at the last time the queue has seen. Messages leave the
     * depth once their processing time has passed, so
     * `enqueued === dequeued + dlqCount + depth` always holds.
     *
     * @param {number} [clockMs]
     */
    getStats(clockMs) {
      advance(clockMs);
      return {
        enqueued,
        dequeued,
        depth: backlog.length,
        dlqCount,
        retries,
        overflowed,
        currentLagMs: Math.max(0, busyUntilMs - nowMs),
        averageLagMs: enqueued === 0 ? 0 : totalLagMs / enqueued
      };
    }
  };
}
