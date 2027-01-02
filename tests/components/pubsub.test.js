import test from "node:test";
import assert from "node:assert/strict";
import { createPubSub, meta } from "../../src/sim/components/pubsub.js";
import { createEngine } from "../../src/sim/engine.js";

const outgoingEdges = [
  { id: "e1", targetNodeId: "billing", topic: "orders" },
  { edgeId: "e2", target: "email", topics: ["orders", "signups"] },
  { id: "e3", targetNodeId: "audit" }
];

function targets(result) {
  return result.nextHops.map((hop) => hop.targetNodeId);
}

test("pubsub exports required meta fields", () => {
  assert.equal(meta.id, "pubsub");
  assert.equal(meta.title, "Pub/Sub Broker");
  assert.equal(meta.category, "messaging");
  assert.deepEqual(meta.params, {
    fanoutLatencyMs: 2,
    maxTopics: 100,
    dropOnZeroSubscribers: true
  });
});

test("fans one message out to every subscriber of its topic", () => {
  const broker = createPubSub({ fanoutLatencyMs: 3 });
  assert.deepEqual(broker.onRequest({ topic: "orders" }, { clockMs: 0, outgoingEdges }), {
    status: "ok",
    serviceTimeMs: 3,
    nextHops: [
      { targetNodeId: "billing", edgeId: "e1" },
      { targetNodeId: "email", edgeId: "e2" },
      { targetNodeId: "audit", edgeId: "e3" }
    ]
  });
  assert.deepEqual(broker.getStats(), {
    published: 1,
    deliveredHops: 3,
    unrouted: 0,
    rejected: 0,
    topics: 1
  });
});

test("filters by topic and sends every topic to edges without a filter", () => {
  const broker = createPubSub();
  assert.deepEqual(targets(broker.onRequest({ topic: "signups" }, { outgoingEdges })), [
    "email",
    "audit"
  ]);
  assert.deepEqual(targets(broker.onRequest({ topic: "refunds" }, { outgoingEdges })), ["audit"]);
  assert.deepEqual(targets(broker.onRequest({}, { outgoingEdges })), ["audit"]);
  // Topics match exactly, not by prefix.
  assert.deepEqual(targets(broker.onRequest({ topic: "order" }, { outgoingEdges })), ["audit"]);
  assert.equal(broker.getStats().deliveredHops, 5);
});

test("an empty topic list subscribes to nothing", () => {
  const broker = createPubSub();
  const edges = [{ id: "e1", targetNodeId: "paused", topics: [] }];
  assert.deepEqual(broker.onRequest({ topic: "orders" }, { outgoingEdges: edges }).nextHops, []);
  assert.equal(broker.getStats().unrouted, 1);
});

test("drops messages without subscribers by default", () => {
  const broker = createPubSub();
  for (const ctx of [{ outgoingEdges: [outgoingEdges[0]] }, { outgoingEdges: [] }, undefined]) {
    assert.deepEqual(broker.onRequest({ topic: "refunds" }, ctx), {
      status: "ok",
      serviceTimeMs: 2,
      nextHops: []
    });
  }
  assert.equal(broker.getStats().published, 3);
  assert.equal(broker.getStats().unrouted, 3);
  assert.equal(broker.getStats().deliveredHops, 0);
});

test("fails messages without subscribers when dropOnZeroSubscribers is false", () => {
  const broker = createPubSub({ dropOnZeroSubscribers: false });
  const result = broker.onRequest({ topic: "refunds" }, { outgoingEdges: [outgoingEdges[0]] });
  assert.equal(result.status, "failed");
  assert.equal(result.reason, "no_subscribers");
  assert.deepEqual(result.nextHops, []);
  assert.equal(broker.getStats().unrouted, 1);
});

test("rejects new topics beyond maxTopics but keeps serving known ones", () => {
  const broker = createPubSub({ maxTopics: 1 });
  assert.equal(broker.onRequest({ topic: "orders" }, { outgoingEdges }).status, "ok");

  const rejected = broker.onRequest({ topic: "signups" }, { outgoingEdges });
  assert.equal(rejected.status, "failed");
  assert.equal(rejected.reason, "topic_limit_exceeded");
  assert.deepEqual(rejected.nextHops, []);

  assert.equal(broker.onRequest({ topic: "orders" }, { outgoingEdges }).status, "ok");
  assert.deepEqual(broker.getStats(), {
    published: 2,
    deliveredHops: 6,
    unrouted: 0,
    rejected: 1,
    topics: 1
  });
});

test("respects ctx.isDown without counting the message", () => {
  const broker = createPubSub();
  const result = broker.onRequest({ topic: "orders" }, { isDown: true, outgoingEdges });
  assert.equal(result.status, "failed");
  assert.equal(result.reason, "node_down");
  assert.deepEqual(result.nextHops, []);
  assert.deepEqual(broker.getStats(), {
    published: 0,
    deliveredHops: 0,
    unrouted: 0,
    rejected: 0,
    topics: 0
  });
});

test("delivers one published message to every subscriber node in the engine", () => {
  const sink = () => ({ onRequest: () => ({ status: "ok", serviceTimeMs: 1, nextHops: [] }) });
  const engine = createEngine({
    nodes: [
      { id: "broker", componentId: "pubsub", params: { fanoutLatencyMs: 4 } },
      { id: "a", componentId: "sink" },
      { id: "b", componentId: "sink" }
    ],
    edges: [
      { id: "e1", from: "broker", to: "a" },
      { id: "e2", from: "broker", to: "b" }
    ],
    registry: { pubsub: createPubSub, sink }
  });
  engine.sendRequest("broker", { topic: "orders" });

  const done = engine.stepUntil(100).filter((event) => event.type === "done");
  assert.deepEqual(
    done.map(({ t, nodeId }) => ({ t, nodeId })),
    [
      { t: 5, nodeId: "a" },
      { t: 5, nodeId: "b" }
    ]
  );
});
