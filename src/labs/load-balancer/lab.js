const DEFAULT_SERVERS = [
  { id: "server-1", name: "Server 1", weight: 3 },
  { id: "server-2", name: "Server 2", weight: 2 },
  { id: "server-3", name: "Server 3", weight: 1 }
];

export function createLabModel(params = {}) {
  const initialServers = params.servers ?? DEFAULT_SERVERS;

  const servers = initialServers.map((server) => ({
    id: server.id,
    name: server.name,
    weight: server.weight ?? 1,
    activeConnections: 0,
    requestsHandled: 0
  }));

  if (servers.length === 0) {
    throw new Error("At least one server is required.");
  }

  const ids = servers.map((server) => server.id);

  if (ids.some((id) => !id) || new Set(ids).size !== ids.length) {
    throw new Error("Every server must have a unique, non-empty id.");
  }

  if (servers.some((server) => !Number.isInteger(server.weight) || server.weight < 1)) {
    throw new Error("Server weights must be positive integers.");
  }

  let roundRobinIndex = 0;
  let leastConnectionsIndex = 0;
  let weightedIndex = 0;
  let nextRequestId = 1;
  let totalRequests = 0;

  const pendingRequests = new Map();

  function dispatchRequest(algorithm = "round-robin") {
    let selectedServer;

    if (algorithm === "round-robin") {
      selectedServer = servers[roundRobinIndex % servers.length];
      roundRobinIndex++;
    } else if (algorithm === "least-connections") {
      const minimum = Math.min(...servers.map((server) => server.activeConnections));

      const candidates = servers.filter((server) => server.activeConnections === minimum);

      selectedServer = candidates[leastConnectionsIndex % candidates.length];

      leastConnectionsIndex++;
    } else if (algorithm === "weighted-round-robin") {
      const schedule = servers.flatMap((server) => Array(server.weight).fill(server));

      selectedServer = schedule[weightedIndex % schedule.length];
      weightedIndex++;
    } else {
      throw new Error(`Unknown algorithm: ${algorithm}`);
    }

    const request = {
      id: nextRequestId++,
      serverId: selectedServer.id
    };

    selectedServer.activeConnections++;
    selectedServer.requestsHandled++;
    totalRequests++;

    pendingRequests.set(request.id, request);

    return { ...request };
  }

  function completeRequest(requestId) {
    const request = pendingRequests.get(requestId);

    if (!request) {
      return false;
    }

    const server = servers.find((item) => item.id === request.serverId);

    server.activeConnections--;
    pendingRequests.delete(requestId);

    return true;
  }

  function getState() {
    return {
      totalRequests,
      pendingRequests: pendingRequests.size,
      servers: servers.map((server) => ({
        ...server,
        trafficPercentage:
          totalRequests === 0
            ? 0
            : Number(((server.requestsHandled / totalRequests) * 100).toFixed(1))
      }))
    };
  }

  function reset() {
    for (const server of servers) {
      server.activeConnections = 0;
      server.requestsHandled = 0;
    }

    pendingRequests.clear();
    roundRobinIndex = 0;
    leastConnectionsIndex = 0;
    weightedIndex = 0;
    nextRequestId = 1;
    totalRequests = 0;
  }

  return {
    dispatchRequest,
    completeRequest,
    getState,
    reset
  };
}
