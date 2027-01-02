import test from "node:test";
import assert from "node:assert/strict";
import { createLabModel } from "../src/labs/load-balancer/lab.js";

test("Round Robin distributes requests across servers in order", () => {
  const lab = createLabModel();

  const results = Array.from({ length: 4 }, () => lab.dispatchRequest("round-robin"));

  assert.deepEqual(
    results.map((request) => request.serverId),
    ["server-1", "server-2", "server-3", "server-1"]
  );
});

test("Least Connections selects servers with the fewest active connections", () => {
  const lab = createLabModel();

  const first = lab.dispatchRequest("least-connections");
  const second = lab.dispatchRequest("least-connections");
  const third = lab.dispatchRequest("least-connections");

  assert.equal(first.serverId, "server-1");

  const state = lab.getState();

  assert.equal(second.serverId, "server-3");
  assert.equal(third.serverId, "server-2");

  for (const server of state.servers) {
    assert.equal(server.activeConnections, 1);
  }
});

test("Weighted Round Robin follows server weights", () => {
  const lab = createLabModel();

  const results = Array.from({ length: 6 }, () => lab.dispatchRequest("weighted-round-robin"));

  assert.deepEqual(
    results.map((request) => request.serverId),
    ["server-1", "server-1", "server-1", "server-2", "server-2", "server-3"]
  );
});

test("completeRequest decreases active connections", () => {
  const lab = createLabModel();

  const request = lab.dispatchRequest();

  assert.equal(lab.getState().pendingRequests, 1);
  assert.equal(lab.completeRequest(request.id), true);
  assert.equal(lab.getState().pendingRequests, 0);
  assert.equal(lab.getState().servers[0].activeConnections, 0);
});

test("completeRequest returns false for unknown or completed requests", () => {
  const lab = createLabModel();

  assert.equal(lab.completeRequest(999), false);

  const request = lab.dispatchRequest();

  assert.equal(lab.completeRequest(request.id), true);
  assert.equal(lab.completeRequest(request.id), false);
});

test("reset clears statistics and restarts request IDs", () => {
  const lab = createLabModel();

  lab.dispatchRequest();
  lab.dispatchRequest();

  lab.reset();

  const state = lab.getState();

  assert.equal(state.totalRequests, 0);
  assert.equal(state.pendingRequests, 0);

  for (const server of state.servers) {
    assert.equal(server.activeConnections, 0);
    assert.equal(server.requestsHandled, 0);
    assert.equal(server.trafficPercentage, 0);
  }

  assert.equal(lab.dispatchRequest().id, 1);
});
