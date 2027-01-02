import test from "node:test";
import assert from "node:assert/strict";
import { gradeArchitecture } from "../src/sim/grader.js";

const resilientTopology = {
  nodes: [
    { id: "lb-1", componentId: "lb" },
    { id: "rl-1", componentId: "rate-limiter" },
    { id: "app-1", componentId: "app" },
    { id: "app-2", componentId: "app" },
    { id: "cache-1", componentId: "cache" },
    { id: "db-1", componentId: "db-primary" },
    { id: "db-2", componentId: "db-replica" }
  ],
  edges: [
    { from: "lb-1", to: "rl-1" },
    { from: "rl-1", to: "app-1" },
    { from: "rl-1", to: "app-2" },
    { from: "app-1", to: "cache-1" },
    { from: "app-2", to: "cache-1" },
    { from: "cache-1", to: "db-1" },
    { from: "db-1", to: "db-2" }
  ]
};

const healthyMetrics = {
  totalRequests: 200,
  p95Ms: 85,
  errorRate: 0.005
};

function findCheck(result, id) {
  const check = result.checks.find((entry) => entry.id === id);
  assert.ok(check, `Expected check "${id}" to be present`);
  return check;
}

test("well-formed redundant architecture with healthy metrics scores 100 and passes", () => {
  const result = gradeArchitecture({
    topology: resilientTopology,
    metrics: healthyMetrics,
    caseStudy: { thresholds: { maxP95Ms: 100, maxErrorRate: 0.01, requireRedundancy: true } }
  });

  assert.equal(result.score, 100);
  assert.equal(result.passed, true);
  assert.ok(result.checks.every((check) => check.status === "pass"));
});

test("empty inputs return low bounded score, passed=false, and structured warnings/failures", () => {
  const result = gradeArchitecture({});
  assert.equal(result.passed, false);
  assert.ok(result.score >= 0 && result.score <= 100);
  assert.equal(findCheck(result, "topology-present").status, "fail");
  assert.equal(findCheck(result, "connectivity").status, "fail");
  assert.equal(findCheck(result, "recommended-primitives").status, "fail");
  assert.equal(findCheck(result, "latency-p95").status, "warn");
  assert.equal(findCheck(result, "error-rate").status, "warn");
});

test("disconnected storage node fails connectivity deterministically", () => {
  const topology = {
    nodes: [
      { id: "lb-1", type: "lb" },
      { id: "app-1", type: "app" },
      { id: "app-2", type: "app" },
      { id: "db-1", type: "db-primary" },
      { id: "db-2", type: "db-replica" }
    ],
    edges: [
      { from: "lb-1", to: "app-1" },
      { from: "lb-1", to: "app-2" }
    ]
  };
  const result = gradeArchitecture({ topology, metrics: healthyMetrics });
  const connectivity = findCheck(result, "connectivity");
  assert.equal(connectivity.status, "fail");
  assert.ok(connectivity.message.includes("db-1, db-2"));
  assert.equal(result.passed, false);
});

test("single database or app node warns by default and fails when redundancy is required", () => {
  const spofTopology = {
    nodes: [
      { id: "lb-1", type: "lb" },
      { id: "rl-1", type: "rate-limiter" },
      { id: "cache-1", type: "cache" },
      { id: "app-1", type: "app" },
      { id: "db-1", type: "db-primary" }
    ],
    edges: [
      { from: "lb-1", to: "rl-1" },
      { from: "rl-1", to: "app-1" },
      { from: "app-1", to: "cache-1" },
      { from: "cache-1", to: "db-1" }
    ]
  };

  const warned = gradeArchitecture({ topology: spofTopology, metrics: healthyMetrics });
  assert.equal(findCheck(warned, "redundancy-spof").status, "warn");
  assert.equal(warned.passed, true);
  assert.equal(warned.score, 90);

  const failed = gradeArchitecture({
    topology: spofTopology,
    metrics: healthyMetrics,
    caseStudy: { thresholds: { requireRedundancy: true } }
  });
  assert.equal(findCheck(failed, "redundancy-spof").status, "fail");
  assert.equal(failed.passed, false);
  assert.equal(failed.score, 80);
});

test("latency and error budgets enforce exact boundary values", () => {
  const atBoundary = gradeArchitecture({
    topology: resilientTopology,
    metrics: { totalRequests: 100, p95Ms: 100, errorRate: 0.01 },
    caseStudy: { thresholds: { maxP95Ms: 100, maxErrorRate: 0.01 } }
  });
  assert.equal(findCheck(atBoundary, "latency-p95").status, "pass");
  assert.equal(findCheck(atBoundary, "error-rate").status, "pass");
  assert.equal(atBoundary.passed, true);

  const overLatency = gradeArchitecture({
    topology: resilientTopology,
    metrics: { totalRequests: 100, p95Ms: 100.1, errorRate: 0.01 },
    caseStudy: { thresholds: { maxP95Ms: 100, maxErrorRate: 0.01 } }
  });
  assert.equal(findCheck(overLatency, "latency-p95").status, "fail");
  assert.equal(overLatency.passed, false);

  const overError = gradeArchitecture({
    topology: resilientTopology,
    metrics: { totalRequests: 100, p95Ms: 50, errorRate: 0.011 },
    caseStudy: { thresholds: { maxP95Ms: 100, maxErrorRate: 0.01 } }
  });
  assert.equal(findCheck(overError, "error-rate").status, "fail");
  assert.equal(overError.passed, false);
});

test("zero-request metrics warn instead of passing silently", () => {
  const result = gradeArchitecture({
    topology: resilientTopology,
    metrics: { totalRequests: 0, p95Ms: 0, errorRate: 0 }
  });
  assert.equal(findCheck(result, "latency-p95").status, "warn");
  assert.equal(findCheck(result, "error-rate").status, "warn");
});

test("grading is deterministic regardless of input node and edge ordering", () => {
  const reversed = {
    nodes: resilientTopology.nodes.slice().reverse(),
    edges: resilientTopology.edges.slice().reverse()
  };
  assert.deepEqual(
    gradeArchitecture({ topology: resilientTopology, metrics: healthyMetrics }),
    gradeArchitecture({ topology: reversed, metrics: healthyMetrics })
  );
});
