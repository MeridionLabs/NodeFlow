import test from "node:test";
import assert from "node:assert/strict";
import { topologyToMermaid } from "../src/export/mermaid.js";
import { topologyToDockerCompose } from "../src/export/docker-compose.js";

test("topologyToMermaid exports empty topology cleanly for LR and TD", () => {
  assert.equal(topologyToMermaid({ nodes: [], edges: [] }), "flowchart LR\n");
  assert.equal(topologyToMermaid({}, { direction: "td" }), "flowchart TD\n");
  assert.equal(topologyToMermaid(), "flowchart LR\n");
});

test("topologyToMermaid rejects unsupported direction", () => {
  assert.throws(() => topologyToMermaid({}, { direction: "RL" }), /Unsupported Mermaid direction/);
});

test("topologyToMermaid sorts nodes and edges deterministically", () => {
  const topologyA = {
    nodes: [
      { id: "db", label: "Primary DB" },
      { id: "app", label: "App Server" },
      { id: "lb", label: "Load Balancer" }
    ],
    edges: [
      { from: "app", to: "db", label: "SQL" },
      { from: "lb", to: "app" }
    ]
  };
  const topologyB = {
    nodes: topologyA.nodes.slice().reverse(),
    edges: topologyA.edges.slice().reverse()
  };

  const outA = topologyToMermaid(topologyA);
  const outB = topologyToMermaid(topologyB);

  assert.equal(outA, outB);
  assert.equal(
    outA,
    [
      "flowchart LR",
      '  app["App Server"]',
      '  db["Primary DB"]',
      '  lb["Load Balancer"]',
      '  app -->|"SQL"| db',
      "  lb --> app",
      ""
    ].join("\n")
  );
});

test("topologyToMermaid sanitizes IDs, avoids reserved words, and resolves collisions", () => {
  const output = topologyToMermaid({
    nodes: [
      { id: "api-1", label: "Dash" },
      { id: "api/1", label: "Slash" },
      { id: "api 1", label: "Space" },
      { id: "end", label: "End Node" },
      { id: "123svc", label: "Numeric Start" }
    ],
    edges: [
      { from: "api-1", to: "api/1" },
      { from: "end", to: "123svc" },
      { from: "api-1", to: "missing" }
    ]
  });

  assert.ok(output.includes('  api_1["Space"]'));
  assert.ok(output.includes('  api_1_2["Dash"]'));
  assert.ok(output.includes('  api_1_3["Slash"]'));
  assert.ok(output.includes('  n_end["End Node"]'));
  assert.ok(output.includes('  n_123svc["Numeric Start"]'));
  assert.ok(output.includes("  api_1_2 --> api_1_3"));
  assert.ok(output.includes("  n_end --> n_123svc"));
  assert.ok(!output.includes("missing"));
});

test("topologyToMermaid escapes special characters in node and edge labels", () => {
  const output = topologyToMermaid({
    nodes: [
      { id: "a", label: 'A & "B" <tag>\nLine2 #1 | pipe' },
      { id: "b", label: "Target" }
    ],
    edges: [{ from: "a", to: "b", label: 'x|y "z" #2' }]
  });

  assert.ok(output.includes('a["A &amp; &quot;B&quot; &lt;tag&gt;<br/>Line2 &#35;1 &#124; pipe"]'));
  assert.ok(output.includes('a -->|"x&#124;y &quot;z&quot; &#35;2"| b'));
});

test("topologyToDockerCompose handles empty topology with educational starter header", () => {
  const output = topologyToDockerCompose({ nodes: [], edges: [] });
  assert.ok(output.includes("Educational architecture starter"));
  assert.ok(output.includes("services: {}"));
});

test("topologyToDockerCompose maps known component types and generates deterministic depends_on", () => {
  const topologyA = {
    nodes: [
      { id: "Cache-1", type: "cache" },
      { id: "primary", componentId: "db-primary" },
      { id: "replica", type: "db-replica" },
      { id: "edge", type: "lb" },
      { id: "gw", type: "gateway" },
      { id: "jobs", type: "queue" },
      { id: "web", type: "app" },
      { id: "static", type: "cdn" },
      { id: "limiter", type: "rate-limiter" }
    ],
    edges: [
      { from: "web", to: "primary" },
      { from: "web", to: "Cache-1" },
      { from: "web", to: "Cache-1" },
      { from: "web", to: "web" },
      { from: "edge", to: "web" },
      { from: "gw", to: "limiter" },
      { from: "web", to: "does-not-exist" }
    ]
  };
  const topologyB = {
    nodes: topologyA.nodes.slice().reverse(),
    edges: topologyA.edges.slice().reverse()
  };

  const outA = topologyToDockerCompose(topologyA, { projectName: "My Demo App" });
  const outB = topologyToDockerCompose(topologyB, { projectName: "My Demo App" });

  assert.equal(outA, outB);
  assert.ok(outA.includes("name: my-demo-app\n"));
  assert.ok(outA.includes("redis:7-alpine"));
  assert.ok(outA.includes("postgres:16-alpine"));
  assert.ok(outA.includes("rabbitmq:3.13-management-alpine"));
  assert.ok(outA.includes("node:20-alpine"));
  assert.ok(outA.includes("nginx:1.27-alpine"));
  assert.ok(outA.includes("${POSTGRES_PASSWORD:-changeme}"));
  assert.ok(!outA.includes("does-not-exist"));

  // Check web depends_on order (sorted & deduplicated) and self-loop excluded.
  const webSection = outA.slice(outA.indexOf("  web:"));
  assert.ok(webSection.includes("    depends_on:\n      - cache-1\n      - primary\n"));
  assert.ok(
    !webSection
      .slice(0, webSection.indexOf("\n\n") + 1 || webSection.length)
      .includes("      - web\n")
  );
});

test("topologyToDockerCompose handles colliding service names and unsupported types", () => {
  const output = topologyToDockerCompose({
    nodes: [
      { id: "svc/a", type: "custom-widget" },
      { id: "svc-a", type: "app" }
    ],
    edges: [{ from: "svc-a", to: "svc/a" }]
  });

  assert.ok(output.includes("  svc-a:\n"));
  assert.ok(output.includes("  svc-a-2:\n"));
  assert.ok(output.includes('Unsupported component type "custom-widget"'));
  assert.ok(output.includes("image: alpine:3.20"));
  assert.ok(output.includes("    depends_on:\n      - svc-a-2\n"));
});
