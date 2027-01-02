import test from "node:test";
import assert from "node:assert/strict";
import { createLabModel } from "../src/labs/replication-leader-election/lab.js";

function steps(model, count) {
  for (let i = 0; i < count; i++) model.step();
}

const nodeState = (model, id) => model.getState().nodes.find((node) => node.id === id);
const statuses = (model) => model.getState().writes.map((entry) => entry.status);

test("starts with one leader and the chosen number of followers", () => {
  for (const followers of [2, 3, 4, 5]) {
    const state = createLabModel({ followers }).getState();
    assert.equal(state.leaderId, "node-1");
    assert.equal(state.term, 1);
    assert.equal(state.nodes.filter((node) => node.role === "follower").length, followers);
  }
});

test("rejects invalid settings", () => {
  for (const params of [
    { followers: 1 },
    { followers: 6 },
    { followers: 2.5 },
    { lagSteps: 0 },
    { electionTimeoutSteps: 0 },
    { mode: "maybe" }
  ]) {
    assert.throws(() => createLabModel(params), RangeError);
  }
  const model = createLabModel();
  assert.throws(() => model.read("node-9"), RangeError);
  assert.throws(() => model.setMode("maybe"), RangeError);
  assert.throws(() => model.setLagSteps(9), RangeError);
});

test("async writes are acknowledged at once and reach followers after the lag", () => {
  const model = createLabModel({ mode: "async", lagSteps: 2 });
  assert.equal(model.write().status, "acknowledged");

  model.step();
  assert.deepEqual(nodeState(model, "node-2").versions, []);
  assert.equal(nodeState(model, "node-2").behind, 1);
  model.step();
  assert.deepEqual(nodeState(model, "node-2").versions, [1]);
  assert.equal(nodeState(model, "node-2").behind, 0);
});

test("sync writes are acknowledged only when the followers have them", () => {
  const model = createLabModel({ mode: "sync", lagSteps: 2 });
  assert.equal(model.write().status, "pending");
  model.step();
  assert.deepEqual(statuses(model), ["pending"]);
  model.step();
  assert.deepEqual(statuses(model), ["acknowledged"]);
});

test("follower reads are stale until replication catches up", () => {
  const model = createLabModel({ lagSteps: 1 });
  model.write();
  model.step();
  model.write();

  assert.deepEqual(model.read("node-2"), {
    ok: true,
    servedBy: "node-2",
    version: 1,
    stale: true
  });
  assert.equal(model.read("node-1").version, 2);
  assert.equal(model.read("node-1").stale, false);

  model.step();
  assert.equal(model.read("node-2").version, 2);
  assert.equal(model.read("node-2").stale, false);
});

test("read-after-write sends reads from stale followers to the leader", () => {
  const model = createLabModel({ lagSteps: 1 });
  model.write();
  const redirected = model.read("node-3", { readAfterWrite: true });
  assert.equal(redirected.servedBy, "node-1");
  assert.equal(redirected.version, 1);
  assert.equal(redirected.stale, false);

  model.step();
  assert.equal(model.read("node-3", { readAfterWrite: true }).servedBy, "node-3");
});

test("an async write is lost when the leader stops before copying it", () => {
  const model = createLabModel({ lagSteps: 2, electionTimeoutSteps: 3 });
  model.write();
  steps(model, 2);
  model.write();
  model.stopNode("node-1");

  assert.equal(model.getState().leaderId, null);
  assert.equal(model.write(), null);
  steps(model, 2);
  assert.equal(model.getState().leaderId, null);
  model.step();

  const state = model.getState();
  assert.equal(state.leaderId, "node-2");
  assert.equal(state.term, 2);
  assert.deepEqual(statuses(model), ["acknowledged", "lost"]);
});

test("a sync write is never lost after it was acknowledged", () => {
  const model = createLabModel({ mode: "sync", lagSteps: 2, electionTimeoutSteps: 1 });
  model.write();
  steps(model, 2);
  model.write();
  model.stopNode("node-1");
  assert.deepEqual(statuses(model), ["acknowledged", "unconfirmed"]);
  model.step();
  assert.deepEqual(statuses(model), ["acknowledged", "dropped"]);
});

test("the node with the most complete log wins the election", () => {
  const model = createLabModel({ followers: 2, lagSteps: 1, electionTimeoutSteps: 1 });
  model.stopNode("node-2");
  model.write();
  model.step();
  model.startNode("node-2");
  // node-1 stops before node-2 has copied the log, so only node-3 has the write.
  model.stopNode("node-1");
  model.step();
  assert.equal(model.getState().leaderId, "node-3");
  assert.deepEqual(statuses(model), ["acknowledged"]);
  model.step();
  assert.deepEqual(nodeState(model, "node-2").versions, [1]);
});

test("no leader is elected without a majority", () => {
  const model = createLabModel({ followers: 2, electionTimeoutSteps: 1 });
  model.stopNode("node-1");
  model.stopNode("node-2");
  steps(model, 10);
  assert.equal(model.getState().leaderId, null);
  assert.equal(model.getState().term, 1);

  model.startNode("node-2");
  model.step();
  assert.equal(model.getState().leaderId, "node-2");
  assert.equal(model.getState().term, 2);
});

test("an old leader comes back as a follower and drops writes the new leader never had", () => {
  const model = createLabModel({ followers: 2, lagSteps: 2, electionTimeoutSteps: 1 });
  model.write();
  model.stopNode("node-1");
  model.step();
  assert.equal(model.getState().leaderId, "node-2");

  model.startNode("node-1");
  assert.equal(nodeState(model, "node-1").role, "follower");
  const oldRead = model.read("node-1");
  assert.equal(oldRead.version, 1);
  assert.equal(oldRead.stale, true);

  model.write();
  steps(model, 2);
  assert.deepEqual(nodeState(model, "node-1").versions, [2]);
  assert.equal(model.read("node-1").stale, false);
});

test("a sync write waits when too few nodes run to form a majority", () => {
  const model = createLabModel({ followers: 2, mode: "sync", lagSteps: 1 });
  model.stopNode("node-2");
  model.stopNode("node-3");
  model.write();
  steps(model, 5);
  assert.deepEqual(statuses(model), ["pending"]);

  model.startNode("node-3");
  model.step();
  assert.deepEqual(statuses(model), ["acknowledged"]);
});

test("lowering the lag does not let a later write overtake an earlier one", () => {
  const model = createLabModel({ lagSteps: 5 });
  model.write();
  model.setLagSteps(1);
  model.write();
  steps(model, 4);
  assert.deepEqual(nodeState(model, "node-2").versions, []);
  model.step();
  assert.deepEqual(nodeState(model, "node-2").versions, [1, 2]);
});

test("reads report stopped nodes and missing leaders", () => {
  const model = createLabModel({ electionTimeoutSteps: 5 });
  model.write();
  model.stopNode("node-1");
  assert.equal(model.read("node-1").reason, "node_down");
  assert.equal(model.read("node-2", { readAfterWrite: true }).reason, "no_leader");
  assert.equal(model.read("node-2").stale, true);
  assert.equal(model.stopNode("node-1"), false);
  assert.equal(model.startNode("node-2"), false);
});

test("sync mode keeps every acknowledged write across many failure patterns", () => {
  // A small generator keeps the patterns varied and the test repeatable.
  let seed = 1;
  const next = (limit) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 16) % limit;
  };
  for (let round = 0; round < 200; round++) {
    const followers = 2 + next(4);
    const model = createLabModel({
      followers,
      mode: "sync",
      lagSteps: 1 + next(3),
      electionTimeoutSteps: 1 + next(3)
    });
    for (let action = 0; action < 60; action++) {
      const id = `node-${1 + next(followers + 1)}`;
      [() => model.write(), () => model.stopNode(id), () => model.startNode(id)][next(3)]();
      model.step();
    }
    assert.ok(!statuses(model).includes("lost"), `round ${round}`);
  }
});

test("the same actions always produce the same state", () => {
  function run() {
    const model = createLabModel({ lagSteps: 1, electionTimeoutSteps: 2 });
    model.write();
    model.stopNode("node-1");
    steps(model, 3);
    model.write();
    model.startNode("node-1");
    steps(model, 2);
    return model.getState();
  }
  assert.deepEqual(run(), run());
});
