/**
 * Pure, deterministic failure injection controller for NodeFlow simulations.
 *
 * Time windows are half-open `[startMs, endMs)` evaluated against virtual `clockMs`.
 * All randomness comes from the caller-provided seeded `rng()` function; zero DOM,
 * `Date.now()`, `Math.random()`, or real timer dependencies.
 *
 * Overlap rules:
 * - `kill_node`: node is down if any active scenario targets it.
 * - `latency_spike`: added latencies from active scenarios on the node are summed.
 * - `packet_drop`: active drop probabilities on the edge combine as independent events
 *   (`1 - product(1 - p_i)`), drawing at most one value from `rng()` when `0 < p < 1`.
 * - `traffic_burst`: active burst multipliers are multiplied together (default `1`).
 */

const VALID_TYPES = new Set(["kill_node", "latency_spike", "packet_drop", "traffic_burst"]);

function assertNonEmptyString(value, fieldName, index) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Failure scenario [${index}]: "${fieldName}" must be a non-empty string.`);
  }
  return value.trim();
}

function assertFiniteNumber(value, fieldName, index) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Failure scenario [${index}]: "${fieldName}" must be a finite number.`);
  }
  return value;
}

function normalizeScenario(raw, index) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`Failure scenario [${index}]: scenario must be a plain object.`);
  }
  const { type } = raw;
  if (!VALID_TYPES.has(type)) {
    throw new Error(
      `Failure scenario [${index}]: unsupported type "${String(type)}". Expected one of ${Array.from(VALID_TYPES).join(", ")}.`
    );
  }

  const startMs = assertFiniteNumber(raw.startMs, "startMs", index);
  const endMs = assertFiniteNumber(raw.endMs, "endMs", index);
  if (startMs < 0) {
    throw new Error(`Failure scenario [${index}]: "startMs" must be >= 0.`);
  }
  if (endMs <= startMs) {
    throw new Error(`Failure scenario [${index}]: "endMs" must be greater than "startMs".`);
  }

  if (type === "kill_node") {
    const nodeId = assertNonEmptyString(raw.nodeId, "nodeId", index);
    return { type, nodeId, startMs, endMs, index };
  }

  if (type === "latency_spike") {
    const nodeId = assertNonEmptyString(raw.nodeId, "nodeId", index);
    const addedLatencyMs = assertFiniteNumber(raw.addedLatencyMs, "addedLatencyMs", index);
    if (addedLatencyMs < 0) {
      throw new Error(`Failure scenario [${index}]: "addedLatencyMs" must be >= 0.`);
    }
    const jitterMs =
      raw.jitterMs === undefined ? 0 : assertFiniteNumber(raw.jitterMs, "jitterMs", index);
    if (jitterMs < 0) {
      throw new Error(`Failure scenario [${index}]: "jitterMs" must be >= 0.`);
    }
    return { type, nodeId, addedLatencyMs, jitterMs, startMs, endMs, index };
  }

  if (type === "packet_drop") {
    const edgeId = assertNonEmptyString(raw.edgeId, "edgeId", index);
    const probability = assertFiniteNumber(raw.probability, "probability", index);
    if (probability < 0 || probability > 1) {
      throw new Error(`Failure scenario [${index}]: "probability" must be between 0 and 1.`);
    }
    return { type, edgeId, probability, startMs, endMs, index };
  }

  const multiplier = assertFiniteNumber(raw.multiplier, "multiplier", index);
  if (multiplier <= 0) {
    throw new Error(`Failure scenario [${index}]: "multiplier" must be > 0.`);
  }
  return { type, multiplier, startMs, endMs, index };
}

function isActive(scenario, clockMs) {
  return Number.isFinite(clockMs) && clockMs >= scenario.startMs && clockMs < scenario.endMs;
}

function assertRng(rng, context) {
  if (typeof rng !== "function") {
    throw new Error(`${context} requires a seeded rng() function.`);
  }
}

/**
 * Create a deterministic failure injection controller from validated scenarios.
 *
 * @param {Array<object>} [scenarios=[]]
 */
export function createFailureController(scenarios = []) {
  if (!Array.isArray(scenarios)) {
    throw new Error("createFailureController expects an array of scenarios.");
  }

  const normalized = scenarios
    .map((scenario, index) => normalizeScenario(scenario, index))
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs || a.index - b.index);

  const killByNode = new Map();
  const latencyByNode = new Map();
  const dropByEdge = new Map();
  const bursts = [];

  for (const scenario of normalized) {
    if (scenario.type === "kill_node") {
      if (!killByNode.has(scenario.nodeId)) {
        killByNode.set(scenario.nodeId, []);
      }
      killByNode.get(scenario.nodeId).push(scenario);
    } else if (scenario.type === "latency_spike") {
      if (!latencyByNode.has(scenario.nodeId)) {
        latencyByNode.set(scenario.nodeId, []);
      }
      latencyByNode.get(scenario.nodeId).push(scenario);
    } else if (scenario.type === "packet_drop") {
      if (!dropByEdge.has(scenario.edgeId)) {
        dropByEdge.set(scenario.edgeId, []);
      }
      dropByEdge.get(scenario.edgeId).push(scenario);
    } else {
      bursts.push(scenario);
    }
  }

  function isNodeDown(nodeId, clockMs) {
    const rules = killByNode.get(nodeId);
    if (!rules) {
      return false;
    }
    return rules.some((rule) => isActive(rule, clockMs));
  }

  function getAddedLatencyMs(nodeId, clockMs, rng) {
    const rules = latencyByNode.get(nodeId);
    if (!rules) {
      return 0;
    }
    let total = 0;
    for (const rule of rules) {
      if (!isActive(rule, clockMs)) {
        continue;
      }
      total += rule.addedLatencyMs;
      if (rule.jitterMs > 0) {
        assertRng(rng, "getAddedLatencyMs with jitterMs > 0");
        total += rng() * rule.jitterMs;
      }
    }
    return total;
  }

  function shouldDropPacket(edgeId, clockMs, rng) {
    const rules = dropByEdge.get(edgeId);
    if (!rules) {
      return false;
    }
    let survivalProbability = 1;
    let matched = false;
    for (const rule of rules) {
      if (!isActive(rule, clockMs)) {
        continue;
      }
      matched = true;
      if (rule.probability === 1) {
        return true;
      }
      survivalProbability *= 1 - rule.probability;
    }
    if (!matched) {
      return false;
    }
    const combinedProbability = 1 - survivalProbability;
    if (combinedProbability <= 0) {
      return false;
    }
    if (combinedProbability >= 1) {
      return true;
    }
    assertRng(rng, "shouldDropPacket with 0 < probability < 1");
    return rng() < combinedProbability;
  }

  function getTrafficMultiplier(clockMs) {
    let multiplier = 1;
    for (const rule of bursts) {
      if (isActive(rule, clockMs)) {
        multiplier *= rule.multiplier;
      }
    }
    return multiplier;
  }

  return {
    isNodeDown,
    getAddedLatencyMs,
    shouldDropPacket,
    getTrafficMultiplier
  };
}
