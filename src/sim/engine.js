/**
 * NodeFlow discrete-event simulation kernel.
 *
 * Pure, deterministic, framework-free: no DOM APIs, no `Date.now()`, no `Math.random()`.
 * All randomness flows through the seeded PRNG handed to components as `ctx.rng()`,
 * so two runs of the same topology + seed produce byte-identical event traces.
 *
 * A component is registered as a factory `(params) => { onRequest(req, ctx) }`.
 * `onRequest` returns `{ status, serviceTimeMs, nextHops: [{ targetNodeId, edgeId }] }`.
 */

const DEFAULT_CONCURRENCY = 1;
const BACKPRESSURE_STATUS = 503;

/** mulberry32: tiny deterministic 32-bit PRNG returning values in [0, 1). */
function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Binary min-heap ordered by virtual time, then by insertion sequence. */
function createEventQueue() {
  const heap = [];

  const before = (a, b) => a.t < b.t || (a.t === b.t && a.seq < b.seq);

  function swap(i, j) {
    const tmp = heap[i];
    heap[i] = heap[j];
    heap[j] = tmp;
  }

  return {
    get size() {
      return heap.length;
    },
    peek() {
      return heap[0];
    },
    push(item) {
      heap.push(item);
      let i = heap.length - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (!before(heap[i], heap[parent])) {
          break;
        }
        swap(i, parent);
        i = parent;
      }
    },
    pop() {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const left = 2 * i + 1;
          const right = left + 1;
          let smallest = i;
          if (left < heap.length && before(heap[left], heap[smallest])) {
            smallest = left;
          }
          if (right < heap.length && before(heap[right], heap[smallest])) {
            smallest = right;
          }
          if (smallest === i) {
            break;
          }
          swap(i, smallest);
          i = smallest;
        }
      }
      return top;
    }
  };
}

/**
 * Create a simulation engine over a static topology.
 *
 * @param {object} options
 * @param {Array<{id: string, componentId: string, params?: object, concurrency?: number, maxQueue?: number, down?: boolean}>} options.nodes
 * @param {Array<{id?: string, from: string, to: string}>} options.edges
 * @param {Record<string, (params: object) => {onRequest: Function}>} options.registry
 * @param {number} [options.seed]
 * @param {object|null} [options.failures] Optional deterministic failure controller.
 */
export function createEngine({
  nodes = [],
  edges = [],
  registry = {},
  seed = 0,
  failures = null
} = {}) {
  const rng = createRng(seed);
  const queue = createEventQueue();

  const nodeById = new Map();
  const handlers = new Map();
  const outgoingByNode = new Map();
  const stateByNode = new Map();

  for (const node of nodes) {
    const factory = registry[node.componentId];
    if (typeof factory !== "function") {
      throw new Error(`No component factory registered for "${node.componentId}"`);
    }
    nodeById.set(node.id, node);
    handlers.set(node.id, factory(node.params ?? {}));
    outgoingByNode.set(node.id, []);
    stateByNode.set(node.id, { inFlight: 0, queue: [] });
  }

  for (const edge of edges) {
    const outgoing = outgoingByNode.get(edge.from);
    if (outgoing) {
      outgoing.push({ edgeId: edge.id ?? null, targetNodeId: edge.to });
    }
  }

  let clockMs = 0;
  let seq = 0;
  let requestCount = 0;
  let pendingEvents = [];

  const nextSeq = () => seq++;

  function emit(type, data) {
    pendingEvents.push({ t: clockMs, seq: nextSeq(), type, ...data });
  }

  function schedule(delayMs, kind, payload) {
    queue.push({ t: clockMs + delayMs, seq: nextSeq(), kind, ...payload });
  }

  function startService(node, state, request, edgeId, fromNodeId) {
    state.inFlight += 1;
    const startedAtMs = clockMs;
    const isDown = Boolean(node.down || failures?.isNodeDown?.(node.id, clockMs));
    const ctx = {
      clockMs,
      nodeId: node.id,
      rng,
      outgoingEdges: outgoingByNode.get(node.id),
      isDown
    };
    const result = handlers.get(node.id).onRequest(request, ctx) ?? {};
    const baseServiceTimeMs = Math.max(0, Number(result.serviceTimeMs) || 0);
    const addedLatencyMs = failures
      ? Math.max(0, Number(failures.getAddedLatencyMs?.(node.id, clockMs, rng)) || 0)
      : 0;
    const serviceTimeMs = baseServiceTimeMs + addedLatencyMs;
    const nextHops = Array.isArray(result.nextHops) ? result.nextHops : [];
    schedule(serviceTimeMs, "service", {
      node,
      state,
      request,
      edgeId,
      fromNodeId,
      startedAtMs,
      status: result.status ?? "ok",
      nextHops
    });
  }

  function deliver({ nodeId, request, edgeId, fromNodeId }) {
    const node = nodeById.get(nodeId);
    if (!node) {
      emit("reject", {
        nodeId,
        requestId: request.id,
        status: BACKPRESSURE_STATUS,
        reason: "unknown_node"
      });
      return;
    }

    if (edgeId !== null && failures?.shouldDropPacket?.(edgeId, clockMs, rng)) {
      emit("reject", {
        nodeId,
        requestId: request.id,
        status: BACKPRESSURE_STATUS,
        reason: "packet_dropped",
        edgeId,
        fromNodeId
      });
      return;
    }

    const state = stateByNode.get(nodeId);
    emit("arrive", { nodeId, requestId: request.id, edgeId, fromNodeId });

    if (node.down || failures?.isNodeDown?.(nodeId, clockMs)) {
      emit("reject", {
        nodeId,
        requestId: request.id,
        status: BACKPRESSURE_STATUS,
        reason: "node_down"
      });
      return;
    }

    const concurrency = node.concurrency ?? DEFAULT_CONCURRENCY;
    if (state.inFlight < concurrency) {
      startService(node, state, request, edgeId, fromNodeId);
      return;
    }

    const maxQueue = node.maxQueue ?? Infinity;
    if (state.queue.length < maxQueue) {
      state.queue.push({ request, edgeId, fromNodeId });
      emit("queued", { nodeId, requestId: request.id, queueDepth: state.queue.length });
      return;
    }

    emit("reject", {
      nodeId,
      requestId: request.id,
      status: BACKPRESSURE_STATUS,
      reason: "queue_overflow",
      queueDepth: state.queue.length
    });
  }

  function completeService({
    node,
    state,
    request,
    status,
    nextHops,
    startedAtMs,
    edgeId,
    fromNodeId
  }) {
    state.inFlight -= 1;
    emit("complete", {
      nodeId: node.id,
      requestId: request.id,
      status,
      serviceTimeMs: clockMs - startedAtMs,
      edgeId,
      fromNodeId
    });

    for (const hop of nextHops) {
      schedule(0, "deliver", {
        nodeId: hop.targetNodeId,
        request,
        edgeId: hop.edgeId ?? null,
        fromNodeId: node.id
      });
    }

    if (nextHops.length === 0) {
      emit("done", { nodeId: node.id, requestId: request.id, status });
    }

    if (state.queue.length > 0) {
      const next = state.queue.shift();
      startService(node, state, next.request, next.edgeId, next.fromNodeId);
    }
  }

  function stepUntil(targetClockMs) {
    while (queue.size > 0) {
      const next = queue.peek();
      if (next.t > targetClockMs) {
        break;
      }
      clockMs = next.t;
      const event = queue.pop();
      if (event.kind === "deliver") {
        deliver(event);
      } else {
        completeService(event);
      }
    }
    if (targetClockMs > clockMs) {
      clockMs = targetClockMs;
    }
    const emitted = pendingEvents;
    pendingEvents = [];
    return emitted;
  }

  function sendRequest(nodeId, payload = {}) {
    const request = { id: `r${requestCount + 1}`, payload };
    requestCount += 1;
    schedule(0, "deliver", { nodeId, request, edgeId: null, fromNodeId: null });
    return request.id;
  }

  return {
    get clockMs() {
      return clockMs;
    },
    get seq() {
      return seq;
    },
    sendRequest,
    stepUntil,
    getNodeState(nodeId) {
      const state = stateByNode.get(nodeId);
      if (!state) {
        return null;
      }
      return { inFlight: state.inFlight, queueDepth: state.queue.length };
    }
  };
}
