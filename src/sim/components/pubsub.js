export const meta = {
  id: "pubsub",
  title: "Pub/Sub Broker",
  category: "messaging",
  params: {
    fanoutLatencyMs: 2,
    maxTopics: 100,
    dropOnZeroSubscribers: true
  }
};

const DEFAULT_TOPIC = "default";

function toNonNegative(value, fallback) {
  const number = Number(value ?? fallback);
  return Number.isFinite(number) ? Math.max(0, number) : fallback;
}

/** Topics an edge subscribes to, or null when the edge receives every topic. */
function edgeTopics(edge) {
  const filter = edge.topics ?? edge.topic;
  if (filter === undefined || filter === null) {
    return null;
  }
  return Array.isArray(filter) ? filter : [filter];
}

/**
 * Creates a deterministic Pub/Sub Broker simulation component.
 *
 * Every published message is copied to each outgoing edge that subscribes to its topic.
 * An edge subscribes with `topic: "orders"` or `topics: ["orders", "refunds"]`. An edge
 * without a filter receives every topic. The topic is read from `req.topic`, or from
 * `req.payload.topic` when the message was sent through the engine.
 *
 * @param {object} [params]
 * @param {number} [params.fanoutLatencyMs] Time to fan one message out in ms.
 * @param {number} [params.maxTopics] Maximum number of distinct topics the broker tracks.
 * @param {boolean} [params.dropOnZeroSubscribers] Accept and drop messages nobody subscribes
 *   to. When false, such messages fail with `no_subscribers`.
 */
export function createPubSub(params = {}) {
  const fanoutLatencyMs = toNonNegative(params.fanoutLatencyMs, meta.params.fanoutLatencyMs);
  const maxTopics = Math.floor(toNonNegative(params.maxTopics, meta.params.maxTopics));
  const dropOnZeroSubscribers = params.dropOnZeroSubscribers ?? meta.params.dropOnZeroSubscribers;

  const topics = new Set();
  let published = 0;
  let deliveredHops = 0;
  let unrouted = 0;
  let rejected = 0;

  function fail(reason) {
    return { status: "failed", reason, serviceTimeMs: fanoutLatencyMs, nextHops: [] };
  }

  return {
    onRequest(req, ctx = {}) {
      if (ctx.isDown) {
        return fail("node_down");
      }

      const topic = req?.topic ?? req?.payload?.topic ?? DEFAULT_TOPIC;
      if (!topics.has(topic)) {
        if (topics.size >= maxTopics) {
          rejected += 1;
          return fail("topic_limit_exceeded");
        }
        topics.add(topic);
      }
      published += 1;

      const edges = Array.isArray(ctx.outgoingEdges) ? ctx.outgoingEdges : [];
      const nextHops = edges
        .filter((edge) => edgeTopics(edge)?.includes(topic) ?? true)
        .map((edge) => ({
          targetNodeId: edge.targetNodeId ?? edge.target,
          edgeId: edge.edgeId ?? edge.id
        }));

      if (nextHops.length === 0) {
        unrouted += 1;
        if (!dropOnZeroSubscribers) {
          return fail("no_subscribers");
        }
      }
      deliveredHops += nextHops.length;

      return { status: "ok", serviceTimeMs: fanoutLatencyMs, nextHops };
    },

    /**
     * `published` counts messages accepted for a tracked topic, `unrouted` those of them that
     * matched no subscriber, and `rejected` messages refused because of `maxTopics`.
     */
    getStats() {
      return { published, deliveredHops, unrouted, rejected, topics: topics.size };
    }
  };
}
