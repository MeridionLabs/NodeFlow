import test from "node:test";
import assert from "node:assert/strict";
import { createLabModel, MAX_BACKLOG, REQUESTS_PER_STEP } from "../src/labs/circuit-breaker/lab.js";

function steps(model, count) {
  for (let i = 0; i < count; i++) model.step();
}

/** Three healthy steps, five steps of outage, then `after` steps with the service repaired. */
function outage(params, after) {
  const model = createLabModel(params);
  steps(model, 3);
  model.setHealthy(false);
  steps(model, 5);
  model.setHealthy(true);
  steps(model, after);
  return model.getState();
}

test("both lanes behave the same while the service is healthy", () => {
  const model = createLabModel();
  steps(model, 4);
  const { retryOnly, withBreaker } = model.getState();
  for (const lane of [retryOnly, withBreaker]) {
    assert.deepEqual(lane.totals, { load: 40, succeeded: 40, failed: 0, fastFailed: 0 });
    assert.equal(lane.backlog, 0);
    assert.equal(lane.recoverySteps, null);
  }
  assert.equal(withBreaker.breakerState, "closed");
  assert.equal(retryOnly.breakerState, null);
});

test("retries multiply the load on a failing service", () => {
  for (const retries of [0, 1, 3, 5]) {
    const model = createLabModel({ retries });
    model.setHealthy(false);
    model.step();
    const [entry] = model.getState().retryOnly.history;
    assert.equal(entry.load, REQUESTS_PER_STEP * (1 + retries));
    assert.equal(entry.failed, REQUESTS_PER_STEP);
  }
});

test("the breaker opens at the threshold and fails the rest fast", () => {
  const model = createLabModel({ retries: 3, failureThreshold: 5 });
  model.setHealthy(false);
  model.step();
  const [entry] = model.getState().withBreaker.history;
  assert.equal(entry.breakerState, "open");
  assert.equal(entry.load, 5);
  // The first request used 4 calls and the second one the fifth, so 8 never reached the service.
  assert.equal(entry.failed, 2);
  assert.equal(entry.fastFailed, 8);
});

test("the breaker sends one probe after each cooldown", () => {
  const model = createLabModel({ cooldownSteps: 3 });
  model.setHealthy(false);
  steps(model, 7);
  const { history } = model.getState().withBreaker;
  assert.deepEqual(
    history.map((entry) => entry.load),
    [5, 0, 0, 1, 0, 0, 1]
  );
  assert.ok(history.every((entry) => entry.breakerState === "open"));
});

test("a successful probe closes the breaker", () => {
  const model = createLabModel({ cooldownSteps: 2 });
  model.setHealthy(false);
  model.step();
  model.setHealthy(true);
  model.step();
  assert.equal(model.getState().withBreaker.breakerState, "open");
  model.step();
  const { breakerState, history, recoverySteps } = model.getState().withBreaker;
  assert.equal(breakerState, "closed");
  assert.equal(history.at(-1).succeeded, REQUESTS_PER_STEP);
  assert.equal(recoverySteps, 2);
});

test("with three retries only the lane with the breaker recovers", () => {
  const { retryOnly, withBreaker } = outage({ retries: 3 }, 50);
  assert.equal(retryOnly.recoverySteps, null);
  assert.equal(retryOnly.history.at(-1).succeeded, 0);
  assert.equal(retryOnly.backlog, MAX_BACKLOG);
  assert.ok(withBreaker.recoverySteps <= 3);
  assert.ok(withBreaker.totals.load < retryOnly.totals.load / 2);
});

test("with one retry both lanes recover, the breaker lane first", () => {
  const { retryOnly, withBreaker } = outage({ retries: 1 }, 50);
  assert.ok(retryOnly.recoverySteps > withBreaker.recoverySteps);
  assert.equal(retryOnly.backlog, 0);
});

test("every request ends in exactly one outcome and the backlog stays bounded", () => {
  const state = outage({ retries: 5, failureThreshold: 20, cooldownSteps: 1 }, 20);
  for (const lane of [state.retryOnly, state.withBreaker]) {
    for (const entry of lane.history) {
      assert.equal(entry.succeeded + entry.failed + entry.fastFailed, REQUESTS_PER_STEP);
      assert.ok(entry.backlog >= 0 && entry.backlog <= MAX_BACKLOG);
    }
  }
});

test("a new outage resets the recovery time", () => {
  const model = createLabModel({ retries: 0 });
  model.setHealthy(false);
  model.step();
  model.setHealthy(true);
  steps(model, 10);
  assert.notEqual(model.getState().retryOnly.recoverySteps, null);
  model.setHealthy(false);
  assert.equal(model.getState().retryOnly.recoverySteps, null);
});

test("settings can change between steps", () => {
  const model = createLabModel({ retries: 3 });
  model.setHealthy(false);
  model.step();
  model.configure({ retries: 0 });
  model.step();
  assert.deepEqual(
    model.getState().retryOnly.history.map((entry) => entry.load),
    [40, 10]
  );
});

test("rejects invalid settings", () => {
  for (const params of [
    { retries: -1 },
    { retries: 6 },
    { retries: 1.5 },
    { failureThreshold: 0 },
    { cooldownSteps: 0 }
  ]) {
    assert.throws(() => createLabModel(params), RangeError);
    assert.throws(() => createLabModel().configure(params), RangeError);
  }
  assert.throws(() => createLabModel().configure({ speed: 1 }), RangeError);
});

test("the same actions always produce the same state", () => {
  assert.deepEqual(outage({ retries: 2 }, 10), outage({ retries: 2 }, 10));
});
