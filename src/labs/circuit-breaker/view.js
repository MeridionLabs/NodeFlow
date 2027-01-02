import { CAPACITY_PER_STEP, createLabModel, LIMITS, REQUESTS_PER_STEP } from "./lab.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const STEP_MS = 1000;
const VISIBLE_STEPS = 20;
const CHART = { width: 300, height: 90 };
// The tallest possible bar: every request uses the maximum number of retries.
const MAX_LOAD = REQUESTS_PER_STEP * (LIMITS.retries.max + 1);

const STYLES = `
.breaker-lab { display: grid; gap: var(--space-3); }
.breaker-lab button, .breaker-lab input { font: inherit; }
.breaker-lab button, .breaker-lab input {
  padding: var(--space-1) var(--space-2);
  color: var(--color-text);
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
}
.breaker-lab input { width: 4.5em; }
.breaker-lab h3, .breaker-lab p { margin: 0; }
.breaker-controls { display: flex; flex-wrap: wrap; gap: var(--space-2) var(--space-3); align-items: center; }
.breaker-lanes { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: var(--space-3); }
.breaker-lane {
  display: grid;
  gap: var(--space-2);
  align-content: start;
  padding: var(--space-3);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
}
.breaker-lane svg { display: block; width: 100%; height: auto; }
.breaker-lane dl { display: grid; grid-template-columns: 1fr auto; gap: var(--space-1) var(--space-2); margin: 0; }
.breaker-lane dt { color: var(--color-muted); }
.breaker-lane dd { margin: 0; font-variant-numeric: tabular-nums; text-align: right; }
.breaker-note { color: var(--color-muted); }
`;

export function mount(container) {
  const doc = container.ownerDocument;
  let model;
  let timer = null;

  function element(tag, { text = "", className = "", attrs = {} } = {}, ...children) {
    const node = doc.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  }

  function svgElement(tag, attrs) {
    const node = doc.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
  }

  function button(text, onClick) {
    const node = element("button", { text, attrs: { type: "button" } });
    node.addEventListener("click", onClick);
    return node;
  }

  function act(change) {
    change();
    render();
  }

  function setting(name, text) {
    const { min, max } = LIMITS[name];
    const input = element("input", { attrs: { type: "number", min, max, step: 1 } });
    input.value = String(model.getState().settings[name]);
    input.addEventListener("change", () => {
      const value = Number(input.value);
      if (input.value !== "" && Number.isInteger(value) && value >= min && value <= max) {
        act(() => model.configure({ [name]: value }));
      } else {
        input.value = String(model.getState().settings[name]);
      }
    });
    return { input, label: element("label", { text: `${text} (${min}–${max}) ` }, input) };
  }

  function createLane(title, { hasBreaker }) {
    const svg = svgElement("svg", {
      viewBox: `0 0 ${CHART.width} ${CHART.height}`,
      role: "img"
    });
    const values = {};
    const list = element("dl");
    const rows = [
      ["load", "Calls to the service, last step"],
      ["succeeded", "Requests succeeded, last step"],
      ["fastFailed", "Requests failed fast, last step"],
      ["totalLoad", "Calls to the service, total"],
      ["totalSucceeded", "Requests succeeded, total"],
      ["backlog", "Old calls waiting in the service"],
      ["recovery", "Recovery time"]
    ];
    if (hasBreaker) rows.unshift(["breaker", "Breaker"]);
    for (const [key, label] of rows) {
      values[key] = element("dd");
      list.append(element("dt", { text: label }), values[key]);
    }

    function drawChart(history) {
      const y = (load) => CHART.height - (load / MAX_LOAD) * CHART.height;
      const slot = CHART.width / VISIBLE_STEPS;
      svg.replaceChildren(
        ...history.slice(-VISIBLE_STEPS).map((entry, index) =>
          svgElement("rect", {
            x: index * slot + 1,
            y: y(entry.load),
            width: slot - 2,
            height: CHART.height - y(entry.load),
            fill: entry.healthy ? "var(--color-accent)" : "var(--color-muted)"
          })
        ),
        svgElement("line", {
          x1: 0,
          x2: CHART.width,
          y1: y(CAPACITY_PER_STEP),
          y2: y(CAPACITY_PER_STEP),
          stroke: "var(--color-text)",
          "stroke-dasharray": "4 4"
        })
      );
      const loads = history.slice(-VISIBLE_STEPS).map((entry) => entry.load);
      svg.setAttribute(
        "aria-label",
        `${title}: calls per step. ${loads.length ? loads.join(", ") : "No steps yet"}.`
      );
    }

    return {
      root: element(
        "section",
        { className: "breaker-lane", attrs: { "aria-label": title } },
        element("h3", { text: title }),
        svg,
        list
      ),
      update(lane, isHealthy, currentStep) {
        const last = lane.history.at(-1);
        drawChart(lane.history);
        if (hasBreaker) values.breaker.textContent = lane.breakerState;
        values.load.textContent = last?.load ?? 0;
        values.succeeded.textContent = last?.succeeded ?? 0;
        values.fastFailed.textContent = last?.fastFailed ?? 0;
        values.totalLoad.textContent = lane.totals.load;
        values.totalSucceeded.textContent = lane.totals.succeeded;
        values.backlog.textContent = lane.backlog;
        const sawOutage = lane.history.some((entry) => !entry.healthy);
        if (!sawOutage) values.recovery.textContent = "no outage yet";
        else if (!isHealthy) values.recovery.textContent = "service is down";
        else if (lane.recoverySteps !== null)
          values.recovery.textContent = `${lane.recoverySteps} steps`;
        else {
          const lastDown = lane.history.findLast((entry) => !entry.healthy).step;
          values.recovery.textContent = `not yet, ${currentStep - lastDown} steps so far`;
        }
      }
    };
  }

  model = createLabModel();
  const settings = [
    setting("retries", "Retries per request"),
    setting("failureThreshold", "Failures that open the breaker"),
    setting("cooldownSteps", "Cooldown steps")
  ];
  const health = button("", () => act(() => model.setHealthy(!model.getState().healthy)));
  const step = button("Step", () => act(() => model.step()));
  const play = button("Play", () => (timer === null ? start() : stop()));
  const reset = button("Reset", () => {
    if (timer !== null) stop();
    act(() => {
      model = createLabModel(model.getState().settings);
    });
  });
  const status = element("p", { attrs: { role: "status" } });
  const retryOnly = createLane("Retries only", { hasBreaker: false });
  const withBreaker = createLane("Retries with a circuit breaker", { hasBreaker: true });

  function start() {
    timer = doc.defaultView.setInterval(() => act(() => model.step()), STEP_MS);
    play.textContent = "Pause";
  }

  function stop() {
    doc.defaultView.clearInterval(timer);
    timer = null;
    play.textContent = "Play";
  }

  function render() {
    const state = model.getState();
    health.textContent = state.healthy ? "Break the service" : "Repair the service";
    retryOnly.update(state.retryOnly, state.healthy, state.step);
    withBreaker.update(state.withBreaker, state.healthy, state.step);
    const served = (lane) => `${lane.history.at(-1).succeeded} of ${REQUESTS_PER_STEP}`;
    const results =
      state.step === 0
        ? ""
        : ` Succeeded in the last step: ${served(state.retryOnly)} with retries only, ` +
          `${served(state.withBreaker)} with the breaker.`;
    status.textContent =
      `Step ${state.step}. The service is ${state.healthy ? "healthy" : "down"}. ` +
      `The breaker is ${state.withBreaker.breakerState}.${results}`;
  }

  const root = element(
    "div",
    { className: "breaker-lab" },
    element("style", { text: STYLES }),
    element("p", {
      text:
        `${REQUESTS_PER_STEP} requests arrive in each step. A healthy service can handle ` +
        `${CAPACITY_PER_STEP} calls per step. Run a few steps, break the service, run a few more, then repair it.`
    }),
    element(
      "div",
      { className: "breaker-controls", attrs: { role: "group", "aria-label": "Simulation" } },
      health,
      step,
      play,
      reset
    ),
    element(
      "div",
      { className: "breaker-controls", attrs: { role: "group", "aria-label": "Settings" } },
      ...settings.map(({ label }) => label)
    ),
    status,
    element("div", { className: "breaker-lanes" }, retryOnly.root, withBreaker.root),
    element("p", {
      className: "breaker-note",
      text: `Bars show calls to the service for the last ${VISIBLE_STEPS} steps. Grey bars are steps in which it was down. The dashed line is its capacity.`
    })
  );
  container.append(root);
  render();

  return () => {
    if (timer !== null) stop();
    root.remove();
  };
}
