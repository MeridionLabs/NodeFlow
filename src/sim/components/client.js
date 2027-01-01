export const meta = {
  id: "client",
  title: "Client",
  category: "traffic",
  params: {
    rps: 100,
    readRatio: 0.8,
    arrivalMode: "constant",
    payloadBytes: 1024,
    keySpace: 1000
  }
};

function toNonNegativeNumber(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

/**
 * Creates a deterministic Client / Traffic Generator simulation component
 * supporting constant and Poisson arrival intervals.
 *
 * @param {object} [params]
 * @param {number} [params.rps] Target request rate in requests per second.
 * @param {number} [params.readRatio] Fraction of requests emitted as reads ("GET") in [0, 1].
 * @param {"constant"|"poisson"} [params.arrivalMode] Inter-arrival timing distribution.
 * @param {number} [params.payloadBytes] Emitted request payload size in bytes.
 * @param {number} [params.keySpace] Number of distinct keys in the generated key space.
 */
export function createClient(params = {}) {
  const rps = toNonNegativeNumber(params.rps ?? meta.params.rps, meta.params.rps);
  const readRatio = Math.min(
    1,
    toNonNegativeNumber(params.readRatio ?? meta.params.readRatio, meta.params.readRatio)
  );
  const arrivalMode = params.arrivalMode === "poisson" ? "poisson" : "constant";
  const payloadBytes = Math.floor(
    toNonNegativeNumber(params.payloadBytes ?? meta.params.payloadBytes, meta.params.payloadBytes)
  );
  const keySpace = Math.max(
    1,
    Math.floor(toNonNegativeNumber(params.keySpace ?? meta.params.keySpace, meta.params.keySpace))
  );

  const meanIntervalMs = rps > 0 ? 1000 / rps : 0;

  let emitted = 0;
  let reads = 0;
  let writes = 0;
  let totalBytes = 0;

  return {
    onRequest(req, ctx = {}) {
      if (ctx.isDown) {
        return {
          status: "failed",
          reason: "node_down",
          serviceTimeMs: 0,
          nextHops: []
        };
      }

      const rng = typeof ctx.rng === "function" ? ctx.rng : () => 0.5;

      let serviceTimeMs = meanIntervalMs;
      if (arrivalMode === "poisson" && meanIntervalMs > 0) {
        const u = Math.min(1 - 1e-12, Math.max(0, rng()));
        serviceTimeMs = -meanIntervalMs * Math.log(1 - u);
      }

      const generatedMethod = rng() < readRatio ? "GET" : "POST";
      const generatedKey = `key:${Math.floor(rng() * keySpace)}`;

      const method = req?.method ?? generatedMethod;
      const key = req?.key ?? generatedKey;
      const bytes = req?.payloadBytes ?? payloadBytes;

      if (req && typeof req === "object") {
        req.method = method;
        req.key = key;
        req.payloadBytes = bytes;
      }

      emitted += 1;
      if (method === "GET") {
        reads += 1;
      } else {
        writes += 1;
      }
      totalBytes += bytes;

      const nextHops = Array.isArray(ctx.outgoingEdges)
        ? ctx.outgoingEdges.map((edge) => ({
            targetNodeId: edge.targetNodeId ?? edge.target,
            edgeId: edge.edgeId ?? edge.id
          }))
        : [];

      return {
        status: "ok",
        serviceTimeMs,
        method,
        key,
        payloadBytes: bytes,
        nextHops
      };
    },

    getStats() {
      return {
        emitted,
        reads,
        writes,
        totalBytes
      };
    }
  };
}
