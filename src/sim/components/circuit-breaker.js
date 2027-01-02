export const meta = {
  id: "circuit-breaker",
  title: "Circuit Breaker",
  category: "resilience",
  params: {
    failureThreshold: 5,
    cooldownMs: 10000,
    halfOpenMaxProbes: 1,
    serviceTimeMs: 1
  }
};

function toNumber(value, fallback, min) {
  const number = Number(value ?? fallback);
  return Number.isFinite(number) ? Math.max(min, number) : fallback;
}

/**
 * Creates a deterministic Circuit Breaker simulation component.
 *
 * - `closed`: requests are forwarded. `failureThreshold` failures in a row open the circuit.
 * - `open`: requests fail at once until `cooldownMs` has passed since the circuit opened.
 * - `half-open`: up to `halfOpenMaxProbes` requests are forwarded as probes. The first probe
 *   success closes the circuit and the first probe failure opens it again.
 *
 * The breaker cannot see what happens downstream, so the caller reports each result with
 * `recordOutcome(ok, clockMs)`. If no probe result arrives within another `cooldownMs`, a new
 * set of probes is allowed, so a lost result cannot block the circuit forever.
 *
 * @param {object} [params]
 * @param {number} [params.failureThreshold] Consecutive failures that open the circuit.
 * @param {number} [params.cooldownMs] Time the circuit stays open before probing in ms.
 * @param {number} [params.halfOpenMaxProbes] Probes allowed while half-open.
 * @param {number} [params.serviceTimeMs] Latency added to forwarded requests in ms.
 */
export function createCircuitBreaker(params = {}) {
  const defaults = meta.params;
  const failureThreshold = Math.floor(
    toNumber(params.failureThreshold, defaults.failureThreshold, 1)
  );
  const cooldownMs = toNumber(params.cooldownMs, defaults.cooldownMs, 0);
  const halfOpenMaxProbes = Math.floor(
    toNumber(params.halfOpenMaxProbes, defaults.halfOpenMaxProbes, 1)
  );
  const serviceTimeMs = toNumber(params.serviceTimeMs, defaults.serviceTimeMs, 0);

  let state = "closed";
  let nowMs = 0;
  let consecutiveFailures = 0;
  let openedAtMs = null;
  let probeWindowStartMs = null;
  let probesSent = 0;
  let forwarded = 0;
  let fastFailed = 0;
  let timesOpened = 0;

  function advance(clockMs) {
    if (Number.isFinite(clockMs) && clockMs > nowMs) {
      nowMs = clockMs;
    }
  }

  function open() {
    state = "open";
    openedAtMs = nowMs;
    timesOpened += 1;
  }

  function close() {
    state = "closed";
    openedAtMs = null;
    consecutiveFailures = 0;
  }

  function startProbeWindow() {
    state = "half-open";
    probeWindowStartMs = nowMs;
    probesSent = 0;
  }

  /** Move to half-open when due, then report whether a request may pass. */
  function admit() {
    if (state === "closed") {
      return true;
    }
    const waitingSinceMs = state === "open" ? openedAtMs : probeWindowStartMs;
    const probesUsedUp = state === "open" || probesSent >= halfOpenMaxProbes;
    if (probesUsedUp && nowMs - waitingSinceMs >= cooldownMs) {
      startProbeWindow();
    }
    if (state === "half-open" && probesSent < halfOpenMaxProbes) {
      probesSent += 1;
      return true;
    }
    return false;
  }

  return {
    onRequest(_req, ctx = {}) {
      if (ctx.isDown) {
        return { status: "failed", reason: "node_down", serviceTimeMs, nextHops: [] };
      }

      advance(ctx.clockMs);

      if (!admit()) {
        fastFailed += 1;
        return { status: "failed", reason: "circuit_open", serviceTimeMs: 0, nextHops: [] };
      }

      forwarded += 1;
      const nextHops = Array.isArray(ctx.outgoingEdges)
        ? ctx.outgoingEdges.map((edge) => ({
            targetNodeId: edge.targetNodeId ?? edge.target,
            edgeId: edge.edgeId ?? edge.id
          }))
        : [];
      return { status: "ok", serviceTimeMs, nextHops };
    },

    /**
     * Report the downstream result of a forwarded request.
     *
     * Results that arrive while the circuit is open belong to requests sent before it opened,
     * so they are ignored.
     *
     * @param {boolean} ok Whether the downstream call succeeded.
     * @param {number} [clockMs] Virtual time of the result.
     * @returns {"closed"|"open"|"half-open"} The state after the result.
     */
    recordOutcome(ok, clockMs) {
      advance(clockMs);
      if (state === "open") {
        return state;
      }
      if (ok) {
        close();
        return state;
      }
      consecutiveFailures += 1;
      if (state === "half-open" || consecutiveFailures >= failureThreshold) {
        open();
      }
      return state;
    },

    getStats() {
      return { state, consecutiveFailures, openedAtMs, timesOpened, forwarded, fastFailed };
    }
  };
}
