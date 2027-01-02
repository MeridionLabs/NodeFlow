/**
 * Pure, deterministic rule-based architecture grader for NodeFlow case studies.
 *
 * Scoring model (total weight = 100, exact integer weights):
 * - `topology-present` (10): pass = 10, fail = 0
 * - `connectivity` (24): pass = 24, warn = 12, fail = 0
 * - `redundancy-spof` (20): pass = 20, warn = 10, fail = 0
 * - `recommended-primitives` (16): pass = 16, warn = 8, fail = 0
 * - `latency-p95` (16): pass = 16, warn = 8, fail = 0
 * - `error-rate` (14): pass = 14, warn = 7, fail = 0
 *
 * `passed` is true when `score >= passScore` (default 70) and no check has status `"fail"`.
 * Missing or zero-request metrics emit `"warn"` rather than silently passing.
 * Zero DOM, wall-clock, or nondeterministic dependencies.
 */

const DEFAULT_MAX_P95_MS = 100;
const DEFAULT_MAX_ERROR_RATE = 0.01;
const DEFAULT_PASS_SCORE = 70;
const DEFAULT_RECOMMENDED_PRIMITIVES = ["lb", "cache", "rate-limiter"];

const ENTRY_TYPES = new Set(["client", "cdn", "gateway", "lb"]);
const APP_TYPES = new Set(["app", "service", "api", "worker"]);
const DB_TYPES = new Set(["db", "db-primary", "db-replica", "database"]);
const STORAGE_TYPES = new Set([...DB_TYPES, "cache", "storage"]);

const PRIMITIVE_SATISFIERS = Object.freeze({
  lb: new Set(["lb", "gateway"]),
  cache: new Set(["cache", "cdn"]),
  "rate-limiter": new Set(["rate-limiter"])
});

function compareStrings(a, b) {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function getNodeType(node) {
  return String(node?.type ?? node?.componentId ?? "")
    .trim()
    .toLowerCase();
}

function getValidNodes(topology) {
  const raw = Array.isArray(topology?.nodes) ? topology.nodes : [];
  const byId = new Map();
  for (const node of raw) {
    if (!node || typeof node.id !== "string" || node.id.trim().length === 0) {
      continue;
    }
    const id = node.id.trim();
    if (!byId.has(id)) {
      byId.set(id, { id, type: getNodeType(node) });
    }
  }
  return Array.from(byId.values()).sort((a, b) => compareStrings(a.id, b.id));
}

function buildGraph(nodes, rawEdges) {
  const nodeIds = new Set(nodes.map((node) => node.id));
  const outgoing = new Map();
  const inDegree = new Map();
  for (const node of nodes) {
    outgoing.set(node.id, []);
    inDegree.set(node.id, 0);
  }

  const edges = Array.isArray(rawEdges) ? rawEdges : [];
  for (const edge of edges) {
    if (!edge || typeof edge.from !== "string" || typeof edge.to !== "string") {
      continue;
    }
    const from = edge.from.trim();
    const to = edge.to.trim();
    if (!nodeIds.has(from) || !nodeIds.has(to)) {
      continue;
    }
    outgoing.get(from).push(to);
    inDegree.set(to, inDegree.get(to) + 1);
  }

  for (const neighbors of outgoing.values()) {
    neighbors.sort(compareStrings);
  }

  return { outgoing, inDegree };
}

function computeReachable(entryIds, outgoing) {
  const visited = new Set();
  const queue = entryIds.slice().sort(compareStrings);
  for (const id of queue) {
    visited.add(id);
  }
  while (queue.length > 0) {
    const current = queue.shift();
    for (const next of outgoing.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited;
}

function checkTopologyPresent(nodes) {
  if (nodes.length === 0) {
    return {
      id: "topology-present",
      title: "Topology has components",
      status: "fail",
      weight: 10,
      message: "Topology contains no valid nodes."
    };
  }
  return {
    id: "topology-present",
    title: "Topology has components",
    status: "pass",
    weight: 10,
    message: `Topology defines ${nodes.length} component${nodes.length === 1 ? "" : "s"}.`
  };
}

function checkConnectivity(nodes, rawEdges) {
  if (nodes.length === 0) {
    return {
      id: "connectivity",
      title: "Entry-to-service/storage connectivity",
      status: "fail",
      weight: 24,
      message: "Cannot verify connectivity on an empty topology."
    };
  }

  const { outgoing, inDegree } = buildGraph(nodes, rawEdges);
  const explicitEntries = nodes.filter((n) => ENTRY_TYPES.has(n.type)).map((n) => n.id);
  const entryIds =
    explicitEntries.length > 0
      ? explicitEntries
      : nodes.filter((n) => inDegree.get(n.id) === 0).map((n) => n.id);

  if (entryIds.length === 0) {
    return {
      id: "connectivity",
      title: "Entry-to-service/storage connectivity",
      status: "fail",
      weight: 24,
      message: "No entry node found (add a client, cdn, gateway, or lb, or remove cycles)."
    };
  }

  const reachable = computeReachable(entryIds, outgoing);
  const targetNodes = nodes.filter((n) => APP_TYPES.has(n.type) || STORAGE_TYPES.has(n.type));
  const checkPool = targetNodes.length > 0 ? targetNodes : nodes;
  const unreachable = checkPool
    .map((n) => n.id)
    .filter((id) => !reachable.has(id))
    .sort(compareStrings);

  if (unreachable.length > 0) {
    return {
      id: "connectivity",
      title: "Entry-to-service/storage connectivity",
      status: "fail",
      weight: 24,
      message: `Unreachable node(s) from entry point(s): ${unreachable.join(", ")}.`
    };
  }

  if (targetNodes.length === 0) {
    return {
      id: "connectivity",
      title: "Entry-to-service/storage connectivity",
      status: "warn",
      weight: 24,
      message: "No service or storage nodes found to verify end-to-end connectivity."
    };
  }

  return {
    id: "connectivity",
    title: "Entry-to-service/storage connectivity",
    status: "pass",
    weight: 24,
    message: `All ${targetNodes.length} service/storage node(s) are reachable from entry point(s).`
  };
}

function checkRedundancy(nodes, caseStudy) {
  const appNodes = nodes.filter((n) => APP_TYPES.has(n.type));
  const dbNodes = nodes.filter((n) => DB_TYPES.has(n.type));
  const requireRedundancy = Boolean(
    caseStudy?.thresholds?.requireRedundancy ?? caseStudy?.requireRedundancy ?? false
  );

  if (appNodes.length === 0 && dbNodes.length === 0) {
    return {
      id: "redundancy-spof",
      title: "Redundancy and single points of failure",
      status: "warn",
      weight: 20,
      message: "Cannot evaluate redundancy without application or database nodes."
    };
  }

  const spofs = [];
  if (appNodes.length === 1) {
    spofs.push(`single application node (${appNodes[0].id})`);
  }
  if (dbNodes.length === 1) {
    spofs.push(`single database node (${dbNodes[0].id})`);
  }

  if (spofs.length > 0) {
    return {
      id: "redundancy-spof",
      title: "Redundancy and single points of failure",
      status: requireRedundancy ? "fail" : "warn",
      weight: 20,
      message: `Single point(s) of failure detected: ${spofs.join("; ")}.`
    };
  }

  return {
    id: "redundancy-spof",
    title: "Redundancy and single points of failure",
    status: "pass",
    weight: 20,
    message: "No single-node application or database bottlenecks detected."
  };
}

function checkRecommendedPrimitives(nodes, caseStudy) {
  if (nodes.length === 0) {
    return {
      id: "recommended-primitives",
      title: "Recommended scale primitives",
      status: "fail",
      weight: 16,
      message: "Topology is empty; missing recommended primitives."
    };
  }

  const rawList =
    caseStudy?.thresholds?.recommendedPrimitives ??
    caseStudy?.recommendedPrimitives ??
    DEFAULT_RECOMMENDED_PRIMITIVES;
  const required = Array.isArray(rawList)
    ? rawList.map((item) => String(item).trim().toLowerCase()).filter(Boolean)
    : DEFAULT_RECOMMENDED_PRIMITIVES;

  if (required.length === 0) {
    return {
      id: "recommended-primitives",
      title: "Recommended scale primitives",
      status: "pass",
      weight: 16,
      message: "No additional scale primitives required by this case study."
    };
  }

  const presentTypes = new Set(nodes.map((n) => n.type));
  const missing = required
    .filter((primitive) => {
      const satisfiers = Object.hasOwn(PRIMITIVE_SATISFIERS, primitive)
        ? PRIMITIVE_SATISFIERS[primitive]
        : new Set([primitive]);
      for (const candidate of satisfiers) {
        if (presentTypes.has(candidate)) {
          return false;
        }
      }
      return true;
    })
    .sort(compareStrings);

  if (missing.length > 0) {
    return {
      id: "recommended-primitives",
      title: "Recommended scale primitives",
      status: "warn",
      weight: 16,
      message: `Consider adding recommended primitive(s): ${missing.join(", ")}.`
    };
  }

  return {
    id: "recommended-primitives",
    title: "Recommended scale primitives",
    status: "pass",
    weight: 16,
    message: "All recommended scale primitives are present."
  };
}

function hasMeasuredTraffic(metrics) {
  if (!metrics || typeof metrics !== "object") {
    return false;
  }
  if (metrics.totalRequests === undefined) {
    return true;
  }
  return Number.isFinite(metrics.totalRequests) && metrics.totalRequests > 0;
}

function checkLatencyP95(metrics, caseStudy) {
  const configured = caseStudy?.thresholds?.maxP95Ms ?? caseStudy?.maxP95Ms;
  const maxP95Ms = Number.isFinite(configured) && configured >= 0 ? configured : DEFAULT_MAX_P95_MS;
  const p95Ms = metrics?.p95Ms;

  if (
    !hasMeasuredTraffic(metrics) ||
    typeof p95Ms !== "number" ||
    !Number.isFinite(p95Ms) ||
    p95Ms < 0
  ) {
    return {
      id: "latency-p95",
      title: "p95 latency budget",
      status: "warn",
      weight: 16,
      message: `Missing p95Ms telemetry; target budget is <= ${maxP95Ms} ms.`
    };
  }

  if (p95Ms > maxP95Ms) {
    return {
      id: "latency-p95",
      title: "p95 latency budget",
      status: "fail",
      weight: 16,
      message: `Observed p95 latency (${p95Ms} ms) exceeds budget (${maxP95Ms} ms).`
    };
  }

  return {
    id: "latency-p95",
    title: "p95 latency budget",
    status: "pass",
    weight: 16,
    message: `Observed p95 latency (${p95Ms} ms) is within budget (${maxP95Ms} ms).`
  };
}

function checkErrorRate(metrics, caseStudy) {
  const configured = caseStudy?.thresholds?.maxErrorRate ?? caseStudy?.maxErrorRate;
  const maxErrorRate =
    Number.isFinite(configured) && configured >= 0 && configured <= 1
      ? configured
      : DEFAULT_MAX_ERROR_RATE;
  const errorRate = metrics?.errorRate;

  if (
    !hasMeasuredTraffic(metrics) ||
    typeof errorRate !== "number" ||
    !Number.isFinite(errorRate) ||
    errorRate < 0 ||
    errorRate > 1
  ) {
    return {
      id: "error-rate",
      title: "Error rate threshold",
      status: "warn",
      weight: 14,
      message: `Missing errorRate telemetry; target ceiling is <= ${maxErrorRate}.`
    };
  }

  if (errorRate > maxErrorRate) {
    return {
      id: "error-rate",
      title: "Error rate threshold",
      status: "fail",
      weight: 14,
      message: `Observed error rate (${errorRate}) exceeds ceiling (${maxErrorRate}).`
    };
  }

  return {
    id: "error-rate",
    title: "Error rate threshold",
    status: "pass",
    weight: 14,
    message: `Observed error rate (${errorRate}) is within ceiling (${maxErrorRate}).`
  };
}

/**
 * Deterministically evaluate a topology and metrics snapshot against a case study.
 *
 * @param {object} [input]
 * @param {object} [input.topology] Topology containing `nodes` and `edges`.
 * @param {object} [input.metrics] Metrics snapshot (from `createMetricsCollector().getSnapshot()`).
 * @param {object} [input.caseStudy] Optional case study metadata and `thresholds`.
 * @returns {{ score: number, passed: boolean, checks: Array<{ id: string, title: string, status: "pass" | "warn" | "fail", message: string }> }}
 */
export function gradeArchitecture({ topology = {}, metrics = null, caseStudy = {} } = {}) {
  const nodes = getValidNodes(topology);
  const rawChecks = [
    checkTopologyPresent(nodes),
    checkConnectivity(nodes, topology?.edges),
    checkRedundancy(nodes, caseStudy),
    checkRecommendedPrimitives(nodes, caseStudy),
    checkLatencyP95(metrics, caseStudy),
    checkErrorRate(metrics, caseStudy)
  ];

  let earned = 0;
  let hasFailure = false;
  const checks = rawChecks.map(({ weight, ...check }) => {
    if (check.status === "pass") {
      earned += weight;
    } else if (check.status === "warn") {
      earned += weight / 2;
    } else {
      hasFailure = true;
    }
    return check;
  });

  const configuredPassScore = caseStudy?.thresholds?.passScore ?? caseStudy?.passScore;
  const passScore =
    Number.isFinite(configuredPassScore) && configuredPassScore >= 0 && configuredPassScore <= 100
      ? configuredPassScore
      : DEFAULT_PASS_SCORE;
  const score = Math.max(0, Math.min(100, Math.round(earned)));

  return {
    score,
    passed: score >= passScore && !hasFailure,
    checks
  };
}
