import { createLabModel, LIMITS } from "./lab.js";

const STEP_MS = 1000;
const LOG_LINES = 8;

const STYLES = `
.replication-lab { display: grid; gap: var(--space-3); }
.replication-lab button, .replication-lab select, .replication-lab input { font: inherit; }
.replication-lab button, .replication-lab select {
  padding: var(--space-1) var(--space-2);
  color: var(--color-text);
  background: var(--color-bg);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
}
.replication-lab button:disabled { color: var(--color-muted); cursor: not-allowed; }
.replication-lab h3, .replication-lab h4, .replication-lab p { margin: 0; }
.replication-controls { display: flex; flex-wrap: wrap; gap: var(--space-2) var(--space-3); align-items: center; }
.replication-nodes {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
.replication-node {
  display: grid;
  gap: var(--space-1);
  align-content: start;
  padding: var(--space-3);
  background: var(--color-surface);
  border: 2px solid var(--color-border);
  border-radius: var(--radius);
}
.replication-node[data-role="leader"] { border-color: var(--color-accent); }
.replication-node[data-role="stopped"] { border-style: dashed; color: var(--color-muted); }
.replication-log { margin: 0; padding-left: var(--space-4); color: var(--color-muted); }
@media (prefers-reduced-motion: no-preference) {
  .replication-node { transition: border-color 200ms ease; }
}
`;

const WRITE_LABELS = {
  pending: "waiting for followers",
  acknowledged: "acknowledged",
  unconfirmed: "no answer, leader stopped",
  dropped: "gone, never acknowledged",
  lost: "LOST after it was acknowledged"
};

function describeRead(id, result) {
  if (!result.ok) {
    return result.reason === "node_down"
      ? `${id} is stopped, so it cannot answer.`
      : `${id} is behind and there is no leader to ask.`;
  }
  const value = result.version === null ? "no data yet" : `write ${result.version}`;
  const via = result.servedBy === id ? id : `${id} passed the read to ${result.servedBy}, which`;
  return `${via} returned ${value} (${result.stale ? "stale" : "up to date"}).`;
}

export function mount(container) {
  const doc = container.ownerDocument;
  let model;
  let timer = null;
  let cards = [];

  function element(tag, { text = "", className = "", attrs = {} } = {}, ...children) {
    const node = doc.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  }

  function button(text, onClick) {
    const node = element("button", { text, attrs: { type: "button" } });
    node.addEventListener("click", onClick);
    return node;
  }

  function select(values, selected) {
    const node = element("select");
    for (const [value, text] of values) {
      const option = element("option", { text });
      option.value = value;
      option.selected = value === selected;
      node.append(option);
    }
    return node;
  }

  const range = ({ min, max }, unit) =>
    Array.from({ length: max - min + 1 }, (_, i) => [String(min + i), `${min + i}${unit}`]);

  const mode = select(
    [
      ["async", "Asynchronous"],
      ["sync", "Synchronous"]
    ],
    "async"
  );
  const followers = select(range(LIMITS.followers, ""), "3");
  const lag = select(range(LIMITS.lagSteps, " steps"), "2");
  const readAfterWrite = element("input", { attrs: { type: "checkbox" } });
  const write = button("Write", () => act(() => model.write()));
  const step = button("Step", () => act(() => model.step()));
  const play = button("Play", () => (timer === null ? start() : stop()));
  const reset = button("Reset", restart);

  const status = element("p", { attrs: { role: "status" } });
  const readResult = element("p", { attrs: { role: "status" } });
  const nodeList = element("ul", { className: "replication-nodes", attrs: { role: "list" } });
  const writeList = element("ul", { className: "replication-log" });
  const eventList = element("ul", { className: "replication-log" });

  function act(change) {
    change();
    render();
  }

  function start() {
    timer = doc.defaultView.setInterval(() => act(() => model.step()), STEP_MS);
    play.textContent = "Pause";
  }

  function stop() {
    doc.defaultView.clearInterval(timer);
    timer = null;
    play.textContent = "Play";
  }

  // Cards are built once per cluster and only updated afterwards, so focus stays in place.
  function createCard(id) {
    const title = element("h4");
    const log = element("p");
    const behind = element("p");
    const read = button(`Read from ${id}`, () => {
      const result = model.read(id, { readAfterWrite: readAfterWrite.checked });
      readResult.textContent = `Read at step ${model.getState().tick}: ${describeRead(id, result)}`;
    });
    const power = button("", () =>
      act(() => {
        const { up } = model.getState().nodes.find((node) => node.id === id);
        if (up) model.stopNode(id);
        else model.startNode(id);
      })
    );
    const item = element("li", { className: "replication-node" }, title, log, behind, read, power);
    return {
      item,
      update(node, hasLeader) {
        item.dataset.role = node.role;
        title.textContent = `${id}: ${node.role}`;
        log.textContent = `Writes: ${node.versions.join(", ") || "none"}`;
        if (!node.up) behind.textContent = "Not running";
        else if (!hasLeader) behind.textContent = "Waiting for a leader";
        else behind.textContent = node.behind ? `${node.behind} behind the leader` : "Up to date";
        power.textContent = `${node.up ? "Stop" : "Start"} ${id}`;
      }
    };
  }

  function render() {
    const state = model.getState();
    for (const [index, node] of state.nodes.entries()) {
      cards[index].update(node, state.leaderId !== null);
    }

    const running = state.nodes.filter((node) => node.up).length;
    let summary = `${state.leaderId} is the leader.`;
    if (state.leaderId === null) {
      summary =
        running < state.majority
          ? `No leader. An election needs ${state.majority} running nodes, but only ${running} run.`
          : `No leader. The election starts in ${state.electionInSteps} steps.`;
    }
    status.textContent = `Step ${state.tick}, term ${state.term}. ${summary}`;
    write.disabled = state.leaderId === null;

    writeList.replaceChildren(
      ...state.writes
        .slice(-LOG_LINES)
        .map((entry) =>
          element("li", { text: `Write ${entry.version}: ${WRITE_LABELS[entry.status]}` })
        )
    );
    eventList.replaceChildren(
      ...state.events
        .slice(-LOG_LINES)
        .reverse()
        .map((event) => element("li", { text: `Step ${event.tick}: ${event.message}` }))
    );
  }

  function restart() {
    if (timer !== null) stop();
    model = createLabModel({
      followers: Number(followers.value),
      mode: mode.value,
      lagSteps: Number(lag.value)
    });
    cards = model.getState().nodes.map((node) => createCard(node.id));
    nodeList.replaceChildren(...cards.map((card) => card.item));
    readResult.textContent = "Read from any node to see what a client would get.";
    render();
  }

  mode.addEventListener("change", () => act(() => model.setMode(mode.value)));
  lag.addEventListener("change", () => act(() => model.setLagSteps(Number(lag.value))));
  followers.addEventListener("change", restart);

  const root = element(
    "div",
    { className: "replication-lab" },
    element("style", { text: STYLES }),
    element(
      "div",
      { className: "replication-controls", attrs: { role: "group", "aria-label": "Cluster" } },
      element("label", { text: "Replication " }, mode),
      element("label", { text: "Followers (resets the lab) " }, followers),
      element("label", { text: "Network lag " }, lag)
    ),
    element(
      "div",
      { className: "replication-controls", attrs: { role: "group", "aria-label": "Simulation" } },
      write,
      step,
      play,
      reset
    ),
    status,
    element("h3", { text: "Nodes" }),
    element(
      "label",
      {},
      readAfterWrite,
      " Read-after-write: send reads from stale nodes to the leader"
    ),
    readResult,
    nodeList,
    element("h3", { text: "Client writes" }),
    writeList,
    element("h3", { text: "Event log" }),
    eventList
  );
  container.append(root);
  restart();

  return () => {
    if (timer !== null) stop();
    root.remove();
  };
}
