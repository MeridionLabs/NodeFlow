export const REQUESTS_PER_STEP = 10;
export const CAPACITY_PER_STEP = 30;
export const MAX_BACKLOG = 100;

export const LIMITS = {
  retries: { min: 0, max: 5 },
  failureThreshold: { min: 1, max: 20 },
  cooldownSteps: { min: 1, max: 10 }
};

function check(name, value) {
  const { min, max } = LIMITS[name];
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer from ${min} to ${max}`);
  }
}

/** Breaker that counts time in steps and lets one probe through while half-open. */
function createBreaker(settings) {
  let state = "closed";
  let failures = 0;
  let openedAt = 0;
  let probeSent = false;

  return {
    get state() {
      return state;
    },
    startStep(step) {
      if (state === "open" && step - openedAt >= settings.cooldownSteps) {
        state = "half-open";
        probeSent = false;
      }
    },
    allows() {
      if (state === "half-open" && !probeSent) {
        probeSent = true;
        return true;
      }
      return state === "closed";
    },
    report(ok, step) {
      if (ok) {
        state = "closed";
        failures = 0;
        return;
      }
      failures += 1;
      if (state === "half-open" || failures >= settings.failureThreshold) {
        state = "open";
        openedAt = step;
      }
    }
  };
}

/**
 * One group of clients with its own copy of the downstream service.
 *
 * A call that gets no answer stays in the service's backlog. The client has given up by then,
 * but the service still spends capacity on it before it reaches new calls.
 */
function createLane(settings, breaker) {
  const history = [];
  let backlog = 0;
  let restoredAt = null;
  let recoverySteps = null;

  return {
    onHealthChange(healthy, step) {
      restoredAt = healthy ? step : null;
      recoverySteps = null;
    },
    runStep(step, healthy) {
      breaker?.startStep(step);
      let capacity = healthy ? CAPACITY_PER_STEP : 0;
      const staleWork = Math.min(backlog, capacity);
      backlog -= staleWork;
      capacity -= staleWork;

      let load = 0;
      let succeeded = 0;
      let failed = 0;
      let fastFailed = 0;

      for (let request = 0; request < REQUESTS_PER_STEP; request++) {
        let outcome = "failed";
        for (let attempt = 0; attempt <= settings.retries; attempt++) {
          if (breaker && !breaker.allows()) {
            // Without any call sent, the request cost the service nothing.
            if (attempt === 0) outcome = "fast-failed";
            break;
          }
          load += 1;
          const ok = capacity > 0;
          if (ok) capacity -= 1;
          else backlog = Math.min(MAX_BACKLOG, backlog + 1);
          breaker?.report(ok, step);
          if (ok) {
            outcome = "succeeded";
            break;
          }
        }
        if (outcome === "succeeded") succeeded += 1;
        else if (outcome === "failed") failed += 1;
        else fastFailed += 1;
      }

      if (restoredAt !== null && recoverySteps === null && succeeded === REQUESTS_PER_STEP) {
        recoverySteps = step - restoredAt;
      }
      history.push({
        step,
        healthy,
        load,
        succeeded,
        failed,
        fastFailed,
        backlog,
        breakerState: breaker?.state ?? null
      });
    },
    getState() {
      const total = (field) => history.reduce((sum, entry) => sum + entry[field], 0);
      return {
        backlog,
        recoverySteps,
        breakerState: breaker?.state ?? null,
        totals: {
          load: total("load"),
          succeeded: total("succeeded"),
          failed: total("failed"),
          fastFailed: total("fastFailed")
        },
        history: history.map((entry) => ({ ...entry }))
      };
    }
  };
}

/**
 * Deterministic comparison of the same traffic with and without a circuit breaker.
 *
 * Each step, `REQUESTS_PER_STEP` requests arrive in both lanes. A failed call is retried at
 * once, up to `retries` times. The service handles `CAPACITY_PER_STEP` calls per step while it
 * is healthy and none while it is down.
 *
 * `recoverySteps` counts the steps from the moment the service is healthy again until a step
 * in which every request succeeds. It is null before that.
 *
 * @param {object} [params]
 * @param {number} [params.retries]
 * @param {number} [params.failureThreshold] Failed calls in a row that open the breaker.
 * @param {number} [params.cooldownSteps] Steps the breaker stays open before it probes.
 */
export function createLabModel({ retries = 3, failureThreshold = 5, cooldownSteps = 3 } = {}) {
  const settings = { retries, failureThreshold, cooldownSteps };
  for (const [name, value] of Object.entries(settings)) check(name, value);

  const retryOnly = createLane(settings, null);
  const withBreaker = createLane(settings, createBreaker(settings));
  let step = 0;
  let healthy = true;

  return {
    setHealthy(next) {
      if (next === healthy) return;
      healthy = next;
      retryOnly.onHealthChange(healthy, step);
      withBreaker.onHealthChange(healthy, step);
    },
    /** Change retries, failureThreshold or cooldownSteps from the next step on. */
    configure(changes) {
      for (const [name, value] of Object.entries(changes)) {
        if (!Object.hasOwn(LIMITS, name)) throw new RangeError(`Unknown setting "${name}"`);
        check(name, value);
      }
      Object.assign(settings, changes);
    },
    step() {
      step += 1;
      retryOnly.runStep(step, healthy);
      withBreaker.runStep(step, healthy);
    },
    getState() {
      return {
        step,
        healthy,
        settings: { ...settings },
        retryOnly: retryOnly.getState(),
        withBreaker: withBreaker.getState()
      };
    }
  };
}
